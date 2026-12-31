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
  organizacaoId: z.string().min(1).max(64),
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

export interface ResultadoSincronizacao {
  status: "ok" | "nao_configurado" | "erro";
  mensagem: string;
  leituras: number;
  desvios: number;
  achadosAbertos: number;
  ausentes: string[];
}

/** Lê catálogo e métricas, grava uma leitura por mapeamento e abre achado nos desvios. */
export async function sincronizarGovernorWeb(opcoes: { agora?: Date; fetchImpl?: typeof fetch; usuarioId?: string | null } = {}): Promise<ResultadoSincronizacao> {
  const agora = opcoes.agora ?? new Date();
  const fetchImpl = opcoes.fetchImpl ?? fetch;
  const vazio = { leituras: 0, desvios: 0, achadosAbertos: 0, ausentes: [] as string[] };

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
    const mensagem = `Sincronização com o GovernorWeb: ${r.leituras} leitura(s), ${r.desvios} desvio(s), ${r.achadosAbertos} achado(s) aberto(s).`;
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
export async function guardarToken(token: string): Promise<string> {
  if (!FORMATO_TOKEN.test(token)) throw new ErroGovernorWeb("Token em formato inválido (esperado gwm_...).");
  const prefixo = token.slice(0, 12);
  await prisma.integracaoGovernorWeb.upsert({
    where: { id: "governorweb" },
    // Token novo pode ser de outra organização do GovernorWeb: a próxima sincronização fixa a nova.
    update: { tokenCifrado: cifrar(token), tokenPrefixo: prefixo, ultimoErro: null, organizacaoGovernorWeb: null },
    create: { id: "governorweb", tokenCifrado: cifrar(token), tokenPrefixo: prefixo },
  });
  return prefixo;
}
