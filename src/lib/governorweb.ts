// src/lib/governorweb.ts
//
// Ponte com o GovernorWeb (v0.9.0). O GovernorWeb mede: entrega, por API com token só leitura, um
// catálogo versionado de métricas de identidade e postura, só com agregados. O GRCWeb julga: cada
// controle pode ter métricas mapeadas com limiar; a sincronização grava a leitura e, fora do limiar,
// abre um achado de origem METRICA (no máximo um aberto por mapeamento).
//
// Segurança da chamada de saída:
//  - a URL vem só do ambiente (GOVERNORWEB_URL), nunca do banco ou do painel (sem SSRF pelo painel);
//  - HTTPS obrigatório (HTTP só para localhost fora de produção), sem seguir redirecionamento,
//    tempo limite e resposta de no máximo 1 MB, validada por esquema;
//  - o token fica cifrado no banco (AES-256-GCM, cifrar) e nunca volta para o navegador nem para o log.
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "./prisma";
import { cifrar, decifrar } from "./cripto";
import { prazoPadrao } from "./achados";
import { excluirArquivo, salvarArquivo } from "./storage";

export const OPERADORES_LIMIAR = ["MENOR_OU_IGUAL", "MAIOR_OU_IGUAL", "IGUAL"] as const;
export type OperadorLimiar = (typeof OPERADORES_LIMIAR)[number];
export const FORMATO_TOKEN = /^gwm_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{43}$/;
export const CODIGO_METRICA = /^[a-z]+\.[a-z0-9_]{1,80}$/;

const TEMPO_LIMITE_MS = 15_000;
/** Dado coletado há mais que isso não comprova o controle (a coleta parou no GovernorWeb). */
export const IDADE_MAXIMA_DADO_MS = 72 * 3_600_000;
const TAMANHO_MAXIMO = 1_000_000;

export class ErroGovernorWeb extends Error {
  override name = "ErroGovernorWeb";
}

/** URL base do GovernorWeb (GOVERNORWEB_URL), validada. Nulo quando a integração não está configurada no ambiente. */
export function urlGovernorWeb(env: Record<string, string | undefined> = process.env): URL | null {
  const bruta = env.GOVERNORWEB_URL?.trim();
  if (!bruta) return null;
  let url: URL;
  try {
    url = new URL(bruta);
  } catch {
    throw new ErroGovernorWeb("GOVERNORWEB_URL inválida.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const http = url.protocol === "http:" && local && env.NODE_ENV !== "production";
  if (url.protocol !== "https:" && !http) throw new ErroGovernorWeb("GOVERNORWEB_URL precisa usar HTTPS (HTTP só para localhost fora de produção).");
  if (url.username || url.password || url.search || url.hash) throw new ErroGovernorWeb("GOVERNORWEB_URL sem usuário, senha, parâmetros ou âncora.");
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url;
}

// looseObject: os campos não validados (escopo, detalhe) continuam no objeto, porque entram no hash.
const metricaSchema = z.looseObject({
  codigo: z.string().regex(CODIGO_METRICA),
  valor: z.number().finite(),
  unidade: z.string().max(20),
  coletadoEm: z.iso.datetime().nullable(),
  // Sem o campo (versão antiga do GovernorWeb, que dava "zero" sem dado), conta como indeterminada.
  indeterminado: z.boolean().default(true),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
});

/** JSON com chaves ordenadas em todos os níveis (o mesmo do GovernorWeb para o hash do snapshot). */
export function jsonCanonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(",")}]`;
  if (valor && typeof valor === "object") {
    const entradas = Object.entries(valor as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${jsonCanonico(v)}`).join(",")}}`;
  }
  return JSON.stringify(valor ?? null);
}

/** Recalcula o hash do snapshot como o GovernorWeb: versão do catálogo + métrica sem o próprio hash. */
export function hashDoSnapshot(versaoCatalogo: string, metrica: Record<string, unknown>): string {
  const semHash = Object.fromEntries(Object.entries(metrica).filter(([k]) => k !== "hash"));
  return createHash("sha256").update(jsonCanonico({ versaoCatalogo, ...semHash }), "utf8").digest("hex");
}

export const respostaMetricasSchema = z.object({
  versaoCatalogo: z.string().min(1).max(40),
  // UUID: o id entra no resumo das revisões importadas e não pode levar quebra de linha.
  organizacaoId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  geradoEm: z.iso.datetime(),
  metricas: z.array(metricaSchema).max(500),
});

const definicaoSchema = z.object({
  codigo: z.string().regex(CODIGO_METRICA),
  titulo: z.string().max(200),
  descricao: z.string().max(1000),
  unidade: z.string().max(20),
  direcao: z.enum(["menor_melhor", "maior_melhor"]),
  limiarSugerido: z.object({ operador: z.enum(["<=", ">=", "="]), valor: z.number().finite() }).nullable(),
  referencias: z.array(z.object({ norma: z.string().max(60), item: z.string().max(40) })).max(20),
});

export const catalogoSchema = z.object({
  versaoCatalogo: z.string().min(1).max(40),
  metricas: z.array(definicaoSchema).max(500),
});

export type DefinicaoMetrica = z.infer<typeof definicaoSchema>;

/** Tradução do limiar sugerido do catálogo para o operador do GRCWeb. */
export const OPERADOR_DO_CATALOGO: Record<"<=" | ">=" | "=", OperadorLimiar> = { "<=": "MENOR_OU_IGUAL", ">=": "MAIOR_OU_IGUAL", "=": "IGUAL" };

export function conforme(valor: number, operador: OperadorLimiar, limiar: number): boolean {
  if (operador === "MENOR_OU_IGUAL") return valor <= limiar;
  if (operador === "MAIOR_OU_IGUAL") return valor >= limiar;
  return Math.abs(valor - limiar) < 1e-9;
}

export const SIMBOLO_OPERADOR: Record<OperadorLimiar, string> = { MENOR_OU_IGUAL: "≤", MAIOR_OU_IGUAL: "≥", IGUAL: "=" };

/** GET no GovernorWeb com o token: sem redirecionamento, com tempo limite e tamanho máximo. */
async function buscar(url: URL, caminho: string, token: string, fetchImpl: typeof fetch): Promise<unknown> {
  // Monta pela origem + caminho base: nunca uma referência relativa (um caminho "//host" trocaria o host).
  const alvo = new URL(`${url.origin}${url.pathname.replace(/\/+$/, "")}${caminho}`);
  if (alvo.origin !== url.origin) throw new ErroGovernorWeb("Endereço do GovernorWeb inválido.");
  let resposta: Response;
  try {
    resposta = await fetchImpl(alvo, {
      method: "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new ErroGovernorWeb("Não foi possível falar com o GovernorWeb (rede, TLS, redirecionamento ou tempo esgotado).");
  }
  if (resposta.status === 401) throw new ErroGovernorWeb("O GovernorWeb recusou o token (vencido, revogado ou de outro ambiente).");
  if (resposta.status === 429) throw new ErroGovernorWeb("O GovernorWeb limitou as consultas deste token. Tente mais tarde.");
  if (!resposta.ok) throw new ErroGovernorWeb(`O GovernorWeb respondeu HTTP ${resposta.status}.`);
  const tamanho = Number(resposta.headers.get("content-length") ?? "0");
  if (tamanho > TAMANHO_MAXIMO) throw new ErroGovernorWeb("Resposta do GovernorWeb grande demais.");
  // Leitura com limite: o content-length pode faltar ou mentir.
  const leitor = resposta.body?.getReader();
  if (!leitor) throw new ErroGovernorWeb("Resposta do GovernorWeb vazia.");
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > TAMANHO_MAXIMO) {
      await leitor.cancel();
      throw new ErroGovernorWeb("Resposta do GovernorWeb grande demais.");
    }
    partes.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(partes).toString("utf8"));
  } catch {
    throw new ErroGovernorWeb("Resposta do GovernorWeb não é JSON.");
  }
}

// ─── Revisões de acesso do GovernorWeb como evidência (v0.10.0) ──────────────────────────────────

/** Métricas que dizem "este controle é de revisão de acesso": quem as mapeia recebe as revisões como evidência. */
export const CODIGOS_REVISAO = ["access.days_since_last_review", "access.revocations_not_applied"];
/** No máximo tantas evidências novas por sincronização (o resto entra nas próximas). */
export const LIMITE_EVIDENCIAS_REVISAO = 20;
const ESCOPOS_REVISAO = ["PRIVILEGIADAS", "CONVIDADOS", "CONECTOR", "INATIVAS_90D"] as const;
const ROTULO_ESCOPO: Record<(typeof ESCOPOS_REVISAO)[number], string> = {
  PRIVILEGIADAS: "contas com role privilegiada",
  CONVIDADOS: "convidados",
  CONECTOR: "todas as contas de um conector",
  INATIVAS_90D: "contas sem login há 90 dias",
};
const contagem = z.number().int().min(0).max(1_000_000);

// Estrito: exatamente os campos da versão 1 (o hash do GovernorWeb cobre só eles). Campo a mais é
// recusado, para nada além de agregados entrar no GRCWeb; campo novo vem com nova versão da API.
const revisaoSchema = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  nome: z.string().max(200),
  escopo: z.enum(ESCOPOS_REVISAO),
  conector: z.string().max(200).nullable(),
  abertaEm: z.iso.datetime(),
  prazoEm: z.iso.datetime(),
  encerradaEm: z.iso.datetime(),
  itens: contagem,
  manter: contagem,
  revogar: contagem,
  semDecisao: contagem,
  revogacoes: z.object({ aplicadas: contagem, pendentes: contagem, indeterminadas: contagem }),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
}).superRefine((r, ctx) => {
  // Números e datas coerentes entre si: um resumo incoerente não vira evidência.
  if (r.itens !== r.manter + r.revogar + r.semDecisao) ctx.addIssue({ code: "custom", message: "itens ≠ manter + revogar + sem decisão" });
  if (r.revogacoes.aplicadas + r.revogacoes.pendentes + r.revogacoes.indeterminadas !== r.revogar) ctx.addIssue({ code: "custom", message: "revogações ≠ revogar" });
  const aberta = Date.parse(r.abertaEm);
  const encerrada = Date.parse(r.encerradaEm);
  if (!(aberta <= encerrada && encerrada <= Date.now() + 5 * 60_000 && Date.parse(r.prazoEm) >= aberta)) ctx.addIssue({ code: "custom", message: "datas incoerentes" });
});
export type RevisaoGovernorWeb = z.infer<typeof revisaoSchema>;
/** Resumo recebido acima disso (JSON canônico) é recusado: só agregados cabem folgados. */
const TAMANHO_MAXIMO_REVISAO = 4096;

export const respostaRevisoesSchema = z.object({
  versao: z.string().min(1).max(10),
  geradoEm: z.iso.datetime(),
  revisoes: z.array(revisaoSchema).max(200),
});

/** Recalcula o hash da revisão como o GovernorWeb: versão da API + revisão sem o próprio hash. */
export function hashDaRevisao(versao: string, revisao: Record<string, unknown>): string {
  const semHash = Object.fromEntries(Object.entries(revisao).filter(([k]) => k !== "hash"));
  return createHash("sha256").update(jsonCanonico({ versao, ...semHash }), "utf8").digest("hex");
}

const dataBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const dataIsoSp = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
/**
 * Texto vindo de fora: sem caracteres de controle, de formatação (inclusive os de direção de texto)
 * e separadores de linha Unicode, que forjariam linhas no resumo; e com tamanho limitado.
 */
const limpo = (t: string, max: number) => t.replace(/[\p{Cc}\p{Cf}\u2028\u2029\u0085]/gu, " ").slice(0, max);
/** JSON só em ASCII (\uXXXX para o resto): o mesmo valor, sem caractere que um visualizador leia como quebra ou inversão. */
const jsonAscii = (valor: unknown) => jsonCanonico(valor).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Resumo em texto que vai como arquivo da evidência: legível para o auditor e com o JSON que recalcula o hash. */
export function textoDaEvidenciaRevisao(r: RevisaoGovernorWeb, versao: string, organizacao: string, lidoEm: Date, bruto: Record<string, unknown>): string {
  const decididos = r.manter + r.revogar;
  const linhas = [
    "GovernorWeb — resumo de revisão de acesso",
    "=========================================",
    "",
    `Revisão: ${limpo(r.nome, 200)}`,
    `Escopo: ${ROTULO_ESCOPO[r.escopo]}${r.conector ? ` (${limpo(r.conector, 200)})` : ""}`,
    `Aberta em ${dataBr(r.abertaEm)}, prazo ${dataBr(r.prazoEm)}, encerrada em ${dataBr(r.encerradaEm)}`,
    "",
    `Contas revisadas: ${r.itens}`,
    `  Manter: ${r.manter}`,
    `  Revogar: ${r.revogar}`,
    `  Sem decisão: ${r.semDecisao}`,
    `Cobertura das decisões: ${r.itens ? Math.floor((decididos / r.itens) * 100) : 0}%`,
    "",
    "Revogações na coleta mais recente do GovernorWeb (no momento da leitura):",
    `  Aplicadas: ${r.revogacoes.aplicadas}`,
    `  Acesso ainda existe: ${r.revogacoes.pendentes}`,
    `  Sem coleta da conta: ${r.revogacoes.indeterminadas}`,
    "",
    "A decisão de cada conta (quem decidiu, quando e o motivo) fica no GovernorWeb, que exporta a campanha em CSV.",
    "No GovernorWeb, ninguém revisa o próprio acesso e a foto das contas é gravada pelo banco na abertura.",
    "",
    `Origem: GovernorWeb, organização ${limpo(organizacao, 64)}, revisão ${r.id}`,
    `Lido pelo GRCWeb em ${lidoEm.toISOString()}`,
    `Hash SHA-256 do resumo (API de revisões, versão ${versao}): ${r.hash}`,
    "",
    "Conteúdo exato recebido (JSON canônico; com a versão, recalcula o hash acima):",
    jsonAscii(bruto),
    "",
  ];
  return linhas.join("\n");
}

type ControleRevisao = { id: string; nome: string };

/**
 * Lê as revisões encerradas no GovernorWeb e cria, em cada controle que mede a revisão de acesso,
 * uma evidência EM_ANALISE com o resumo (o auditor aprova ou rejeita). Só entram as revisões mais
 * novas que a última importada naquele controle; na primeira vez, só a mais recente (histórico velho
 * não renova o controle). A evidência sai em nome de quem responde pela importação (o ADMIN que
 * cadastrou o token): a segregação de funções de sempre impede que ele mesmo a aprove.
 * `contador` é atualizado a cada evidência criada, para a contagem valer mesmo se algo falhar no meio.
 */
async function importarRevisoes(
  url: URL,
  token: string,
  fetchImpl: typeof fetch,
  controles: ControleRevisao[],
  organizacao: string,
  responsavelId: string | null,
  agora: Date,
  contador: { evidenciasRevisao: number },
): Promise<void> {
  if (!responsavelId) throw new ErroGovernorWeb("cadastre o token de novo em Integrações (é preciso saber quem responde pela importação).");
  const bruto = await buscar(url, "/api/v1/revisoes", token, fetchImpl);
  const resposta = respostaRevisoesSchema.safeParse(bruto);
  if (!resposta.success) throw new ErroGovernorWeb("Revisões do GovernorWeb em formato inesperado.");
  const listaBruta = (bruto as { revisoes: Record<string, unknown>[] }).revisoes ?? [];
  const brutas = new Map(listaBruta.map((x) => [x.id as string, x]));
  if (brutas.size !== listaBruta.length) throw new ErroGovernorWeb("O GovernorWeb devolveu revisões repetidas.");
  for (const r of resposta.data.revisoes) {
    const bruta = brutas.get(r.id) ?? {};
    if (jsonCanonico(bruta).length > TAMANHO_MAXIMO_REVISAO) throw new ErroGovernorWeb(`A revisão ${r.id} veio grande demais para um resumo.`);
    if (hashDaRevisao(resposta.data.versao, bruta) !== r.hash) throw new ErroGovernorWeb(`O hash da revisão ${r.id} não confere com o conteúdo recebido.`);
  }
  const ordenadas = [...resposta.data.revisoes].sort((a, b) => Date.parse(a.encerradaEm) - Date.parse(b.encerradaEm));
  for (const c of controles) {
    const ultima = await prisma.revisaoAcessoImportada.findFirst({ where: { controleId: c.id }, orderBy: { encerradaEm: "desc" }, select: { encerradaEm: true } });
    const candidatas = ultima ? ordenadas.filter((r) => Date.parse(r.encerradaEm) > ultima.encerradaEm.getTime()) : ordenadas.slice(-1);
    for (const r of candidatas) {
      if (contador.evidenciasRevisao >= LIMITE_EVIDENCIAS_REVISAO) return;
      const bruta = brutas.get(r.id) ?? {};
      const nomeArquivo = `revisao-acesso-${dataIsoSp(r.encerradaEm)}-${r.id.slice(0, 8)}.txt`;
      const upload = await salvarArquivo(new File([textoDaEvidenciaRevisao(r, resposta.data.versao, organizacao, agora, bruta)], nomeArquivo, { type: "text/plain" }));
      const alertas = [r.semDecisao ? `${r.semDecisao} sem decisão` : null, r.revogacoes.pendentes ? `${r.revogacoes.pendentes} revogação(ões) ainda não aplicada(s)` : null].filter(Boolean);
      try {
        await prisma.$transaction(async (tx) => {
          const ev = await tx.evidencia.create({
            data: {
              controleId: c.id,
              urlArquivo: upload.urlArquivo,
              nomeArquivo: upload.nomeArquivo,
              status: "EM_ANALISE",
              descricao: limpo(
                `Revisão de acesso do GovernorWeb: ${r.nome} (${ROTULO_ESCOPO[r.escopo]}). ${r.itens} conta(s): ${r.manter} manter, ${r.revogar} revogar${alertas.length ? `; atenção: ${alertas.join(", ")}` : ""}. Importada automaticamente; confira antes de aprovar.`,
                1000,
              ),
              periodoReferencia: `Revisão aberta em ${dataBr(r.abertaEm)} e encerrada em ${dataBr(r.encerradaEm)}`,
              enviadoPorId: responsavelId,
            },
          });
          await tx.revisaoAcessoImportada.create({
            data: { revisaoGovernorWebId: r.id, organizacaoGovernorWeb: organizacao, controleId: c.id, evidenciaId: ev.id, hash: r.hash, encerradaEm: new Date(r.encerradaEm), snapshot: bruta as object },
          });
          await tx.logAtividade.create({
            data: {
              usuarioId: responsavelId,
              acao: "EVIDENCIA_GOVERNORWEB",
              detalhes: `Revisão de acesso do GovernorWeb (${r.id.slice(0, 8)}, encerrada em ${dataBr(r.encerradaEm)}) importada como evidência em análise no controle "${c.nome}", em nome de quem cadastrou o token.`,
            },
          });
        });
        contador.evidenciasRevisao++;
      } catch (erro: unknown) {
        await excluirArquivo(upload.urlArquivo).catch(() => undefined);
        // P2002: outra sincronização importou ao mesmo tempo (índice único por revisão e controle).
        if ((erro as { code?: string })?.code !== "P2002") throw erro;
      }
    }
  }
}

export interface ResultadoSincronizacao {
  status: "ok" | "nao_configurado" | "erro";
  mensagem: string;
  leituras: number;
  desvios: number;
  achadosAbertos: number;
  ausentes: string[];
  evidenciasRevisao: number;
}

/** Lê catálogo e métricas, grava uma leitura por mapeamento e abre achado nos desvios. */
export async function sincronizarGovernorWeb(opcoes: { agora?: Date; fetchImpl?: typeof fetch; usuarioId?: string | null } = {}): Promise<ResultadoSincronizacao> {
  const agora = opcoes.agora ?? new Date();
  const fetchImpl = opcoes.fetchImpl ?? fetch;
  const vazio = { leituras: 0, desvios: 0, achadosAbertos: 0, ausentes: [] as string[], evidenciasRevisao: 0 };

  let url: URL | null;
  try {
    url = urlGovernorWeb();
  } catch (e) {
    return { status: "erro", mensagem: e instanceof Error ? e.message : "GOVERNORWEB_URL inválida.", ...vazio };
  }
  const integracao = await prisma.integracaoGovernorWeb.findUnique({ where: { id: "governorweb" } });
  if (!url || !integracao?.tokenCifrado) return { status: "nao_configurado", mensagem: "Integração com o GovernorWeb não configurada.", ...vazio };

  try {
    const token = decifrar(integracao.tokenCifrado);
    if (!token || !FORMATO_TOKEN.test(token)) throw new ErroGovernorWeb("Token guardado em formato inválido. Cadastre o token de novo.");
    const catalogo = catalogoSchema.safeParse(await buscar(url, "/api/v1/metricas/catalogo", token, fetchImpl));
    if (!catalogo.success) throw new ErroGovernorWeb("Catálogo do GovernorWeb em formato inesperado.");
    const brutas = await buscar(url, "/api/v1/metricas", token, fetchImpl);
    const metricas = respostaMetricasSchema.safeParse(brutas);
    if (!metricas.success) throw new ErroGovernorWeb("Métricas do GovernorWeb em formato inesperado.");
    // Hash e snapshot sobre o JSON exatamente como veio (sem os padrões que o esquema acrescenta).
    const brutasPorCodigo = new Map(((brutas as { metricas: Record<string, unknown>[] }).metricas ?? []).map((m) => [m.codigo as string, m]));

    // Token de outra organização do GovernorWeb (ambiente de laboratório, outro cliente): para tudo.
    if (integracao.organizacaoGovernorWeb && integracao.organizacaoGovernorWeb !== metricas.data.organizacaoId) {
      throw new ErroGovernorWeb("O token lê outra organização do GovernorWeb que a da última sincronização. Se a troca foi intencional, cadastre o token de novo.");
    }
    // Hash de cada métrica conferido na chegada: o snapshot guardado na leitura recalcula o mesmo hash depois.
    for (const m of metricas.data.metricas) {
      if (hashDoSnapshot(metricas.data.versaoCatalogo, brutasPorCodigo.get(m.codigo) ?? {}) !== m.hash) throw new ErroGovernorWeb(`O hash da métrica ${m.codigo} não confere com o conteúdo recebido.`);
    }

    const porCodigo = new Map(metricas.data.metricas.map((m) => [m.codigo, m]));
    const titulos = new Map(catalogo.data.metricas.map((m) => [m.codigo, m.titulo]));
    const mapeamentos = await prisma.metricaControle.findMany({ where: { ativo: true }, include: { controle: { select: { id: true, nome: true, responsavelEmail: true } } } });

    const r = { ...vazio, ausentes: [] as string[] };
    const abrirAchado = async (map: (typeof mapeamentos)[number], titulo: string, descricao: string) => {
      try {
        await prisma.$transaction([
          prisma.achado.create({
            data: {
              titulo: `${titulo} (${map.controle.nome})`.slice(0, 200),
              descricao,
              severidade: map.severidadeDesvio,
              origem: "METRICA",
              responsavelEmail: map.controle.responsavelEmail,
              prazo: prazoPadrao(map.severidadeDesvio, agora),
              controleId: map.controle.id,
              mapeamentoMetricaId: map.id,
            },
          }),
          prisma.logAtividade.create({ data: { acao: "ACHADO_METRICA", detalhes: `Achado aberto automaticamente: ${map.codigo} no controle "${map.controle.nome}".` } }),
        ]);
        r.achadosAbertos++;
      } catch (erro: unknown) {
        // P2002: já existe achado de métrica aberto para este mapeamento (índice único parcial).
        if ((erro as { code?: string })?.code !== "P2002") throw erro;
      }
    };

    for (const map of mapeamentos) {
      const m = porCodigo.get(map.codigo);
      if (!m) {
        // Métrica mapeada que o GovernorWeb deixou de devolver: o controle ficaria sem medição em silêncio.
        r.ausentes.push(map.codigo);
        r.desvios++;
        await abrirAchado(map, `Métrica ausente: ${titulos.get(map.codigo) ?? map.codigo}`, `O GovernorWeb não devolveu ${map.codigo} na sincronização (catálogo ${metricas.data.versaoCatalogo}). Sem a métrica, o controle deixou de ser medido.`);
        continue;
      }
      const coletadoEm = m.coletadoEm ? new Date(m.coletadoEm) : null;
      // Dado velho (a coleta parou no GovernorWeb) ou sem data também não comprova o controle.
      const desatualizada = !coletadoEm || agora.getTime() - coletadoEm.getTime() > IDADE_MAXIMA_DADO_MS;
      const ok = !m.indeterminado && !desatualizada && conforme(m.valor, map.operador, map.limiar);
      await prisma.leituraMetrica.create({
        data: {
          mapeamentoId: map.id,
          codigo: m.codigo,
          valor: m.valor,
          unidade: m.unidade,
          limiar: map.limiar,
          operador: map.operador,
          conforme: ok,
          indeterminado: m.indeterminado || desatualizada,
          coletadoEm,
          hashSnapshot: m.hash,
          versaoCatalogo: metricas.data.versaoCatalogo,
          snapshot: (brutasPorCodigo.get(m.codigo) ?? {}) as object,
        },
      });
      r.leituras++;
      if (ok) continue;
      r.desvios++;
      const titulo = titulos.get(m.codigo) ?? m.codigo;
      const motivo = m.indeterminado
        ? `O GovernorWeb não tinha dado suficiente para afirmar ${m.codigo} (valor ${m.valor} ${m.unidade}, marcado como indeterminado: sem coleta ou com informação desconhecida). Sem esse dado, a métrica não comprova o controle. `
        : desatualizada
          ? `O dado de ${m.codigo} foi coletado ${coletadoEm ? `em ${m.coletadoEm}` : "sem data"}, há mais de ${IDADE_MAXIMA_DADO_MS / 3_600_000} horas: a coleta parou no GovernorWeb e a métrica não comprova o controle. `
          : `O GovernorWeb mediu ${m.codigo} = ${m.valor} ${m.unidade}, fora do limiar ${SIMBOLO_OPERADOR[map.operador]} ${map.limiar} definido para o controle. `;
      await abrirAchado(
        map,
        `${m.indeterminado ? "Métrica sem dado" : desatualizada ? "Métrica desatualizada" : "Desvio de métrica"}: ${titulo}`,
        motivo + `Dado coletado em ${m.coletadoEm ?? "data não informada"}; hash do snapshot ${m.hash} (catálogo ${metricas.data.versaoCatalogo}).`,
      );
    }

    const avisos: string[] = [];
    // Revisões de acesso como evidência: só quando algum controle mede a revisão de acesso (poupa o
    // limite de consultas do token). Falha aqui vira aviso, sem desfazer as leituras das métricas.
    const controlesRevisao = [...new Map(mapeamentos.filter((m) => CODIGOS_REVISAO.includes(m.codigo)).map((m) => [m.controle.id, { id: m.controle.id, nome: m.controle.nome }])).values()];
    if (controlesRevisao.length) {
      try {
        await importarRevisoes(url, token, fetchImpl, controlesRevisao, metricas.data.organizacaoId, integracao.tokenCadastradoPorId, agora, r);
      } catch (erro) {
        if (!(erro instanceof ErroGovernorWeb)) console.error("[governorweb] revisões", erro instanceof Error ? erro.name : "erro");
        avisos.push(`Revisões de acesso não importadas: ${erro instanceof ErroGovernorWeb ? erro.message : "falha inesperada."}`);
      }
    }
    if (r.ausentes.length) avisos.push(`Métricas mapeadas que o GovernorWeb não devolveu: ${r.ausentes.slice(0, 10).join(", ")}.`);
    if (integracao.versaoCatalogo && integracao.versaoCatalogo !== catalogo.data.versaoCatalogo) {
      avisos.push(`O catálogo do GovernorWeb mudou de ${integracao.versaoCatalogo} para ${catalogo.data.versaoCatalogo}: revise os mapeamentos.`);
      await prisma.logAtividade.create({ data: { acao: "GOVERNORWEB_CATALOGO_MUDOU", detalhes: avisos[avisos.length - 1] as string } });
    }
    await prisma.integracaoGovernorWeb.update({
      where: { id: "governorweb" },
      data: {
        catalogo: catalogo.data.metricas,
        versaoCatalogo: catalogo.data.versaoCatalogo,
        organizacaoGovernorWeb: metricas.data.organizacaoId,
        ultimaSincronizacaoEm: agora,
        ultimoErro: avisos.length ? avisos.join(" ") : null,
      },
    });
    const mensagem = `Sincronização com o GovernorWeb: ${r.leituras} leitura(s), ${r.desvios} desvio(s), ${r.achadosAbertos} achado(s) aberto(s)${r.evidenciasRevisao ? `, ${r.evidenciasRevisao} evidência(s) de revisão de acesso para análise` : ""}.`;
    await prisma.logAtividade.create({ data: { usuarioId: opcoes.usuarioId ?? null, acao: "GOVERNORWEB_SINCRONIZADO", detalhes: mensagem } });
    return { status: "ok", mensagem, ...r };
  } catch (erro) {
    // Mensagens próprias apenas: nunca o corpo da resposta nem o token.
    const mensagem = erro instanceof ErroGovernorWeb ? erro.message : "Falha inesperada na sincronização com o GovernorWeb.";
    if (!(erro instanceof ErroGovernorWeb)) console.error("[governorweb]", erro instanceof Error ? erro.name : "erro");
    await prisma.integracaoGovernorWeb.update({ where: { id: "governorweb" }, data: { ultimoErro: mensagem } }).catch(() => undefined);
    await prisma.logAtividade.create({ data: { usuarioId: opcoes.usuarioId ?? null, acao: "GOVERNORWEB_FALHOU", detalhes: mensagem } }).catch(() => undefined);
    return { status: "erro", mensagem, ...vazio };
  }
}

/** Guarda o token cifrado (o painel nunca lê de volta). */
export async function guardarToken(token: string, cadastradoPorId: string | null = null): Promise<string> {
  if (!FORMATO_TOKEN.test(token)) throw new ErroGovernorWeb("Token em formato inválido (esperado gwm_...).");
  const prefixo = token.slice(0, 12);
  await prisma.integracaoGovernorWeb.upsert({
    where: { id: "governorweb" },
    // Token novo pode ser de outra organização do GovernorWeb: a próxima sincronização fixa a nova.
    // Quem cadastra responde pelas evidências importadas com ele (e não as aprova).
    update: { tokenCifrado: cifrar(token), tokenPrefixo: prefixo, ultimoErro: null, organizacaoGovernorWeb: null, tokenCadastradoPorId: cadastradoPorId },
    create: { id: "governorweb", tokenCifrado: cifrar(token), tokenPrefixo: prefixo, tokenCadastradoPorId: cadastradoPorId },
  });
  return prefixo;
}
