// src/lib/storage.ts
//
// Armazenamento local das evidências, FORA da pasta public/: nenhum arquivo é servido sem passar
// pela rota autenticada /api/evidencias/[id]/arquivo. A interface permite trocar por Azure Blob/S3
// sem mudar as rotas.

import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

export const DIRETORIO_UPLOADS = path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "storage", "uploads"));

// Extensão permitida -> tipo servido no download. Nada executável e nada renderizável como HTML/SVG.
const TIPOS: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".zip": "application/zip",
};

// Assinaturas (magic bytes) conferidas para os formatos binários mais comuns
const ASSINATURAS: Record<string, number[][]> = {
  ".pdf": [[0x25, 0x50, 0x44, 0x46]],
  ".png": [[0x89, 0x50, 0x4e, 0x47]],
  ".jpg": [[0xff, 0xd8, 0xff]],
  ".jpeg": [[0xff, 0xd8, 0xff]],
  ".gif": [[0x47, 0x49, 0x46, 0x38]],
  ".webp": [[0x52, 0x49, 0x46, 0x46]],
  ".docx": [[0x50, 0x4b, 0x03, 0x04]],
  ".xlsx": [[0x50, 0x4b, 0x03, 0x04]],
  ".pptx": [[0x50, 0x4b, 0x03, 0x04]],
  ".zip": [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]],
  ".doc": [[0xd0, 0xcf, 0x11, 0xe0]],
  ".xls": [[0xd0, 0xcf, 0x11, 0xe0]],
  ".ppt": [[0xd0, 0xcf, 0x11, 0xe0]],
};

export const TAMANHO_MAXIMO_BYTES = 20 * 1024 * 1024;

export class ErroUpload extends Error {}

export type ResultadoUpload = {
  urlArquivo: string; // identificador interno: "armazenamento:<uuid><ext>"
  nomeArquivo: string; // nome original, só para exibição
  tamanhoBytes: number;
  mimeType: string;
};

function confereAssinatura(ext: string, buffer: Buffer): boolean {
  const esperadas = ASSINATURAS[ext];
  if (!esperadas) return true; // .txt e .csv: sem assinatura fixa
  return esperadas.some((assinatura) => assinatura.every((byte, i) => buffer[i] === byte));
}

function nomeExibicaoSeguro(nome: string): string {
  return path.basename(nome).replace(/[\u0000-\u001f\u007f"\\/<>]/g, "_").slice(0, 200) || "arquivo";
}

export async function salvarArquivo(arquivo: File): Promise<ResultadoUpload> {
  if (arquivo.size === 0) throw new ErroUpload("Arquivo vazio.");
  if (arquivo.size > TAMANHO_MAXIMO_BYTES) throw new ErroUpload("Arquivo excede o limite de 20 MB.");

  const nomeOriginal = nomeExibicaoSeguro(arquivo.name);
  const ext = path.extname(nomeOriginal).toLowerCase();
  if (!TIPOS[ext]) {
    throw new ErroUpload(`Tipo de arquivo não permitido. Formatos aceitos: ${Object.keys(TIPOS).join(", ")}`);
  }

  const buffer = Buffer.from(await arquivo.arrayBuffer());
  if (!confereAssinatura(ext, buffer)) {
    throw new ErroUpload("O conteúdo do arquivo não corresponde à extensão informada.");
  }

  const nomeInterno = `${crypto.randomUUID()}${ext}`;
  await fs.mkdir(/*turbopackIgnore: true*/ DIRETORIO_UPLOADS, { recursive: true, mode: 0o750 });
  await fs.writeFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ DIRETORIO_UPLOADS, nomeInterno), buffer, { mode: 0o640, flag: "wx" });

  return { urlArquivo: `armazenamento:${nomeInterno}`, nomeArquivo: nomeOriginal, tamanhoBytes: arquivo.size, mimeType: TIPOS[ext] };
}

// Resolve o caminho físico a partir do identificador gravado no banco, sem permitir sair do diretório.
// Aceita também o formato antigo "/uploads/<arquivo>" para não quebrar registros existentes.
function caminhoFisico(urlArquivo: string): string | null {
  const nome = path.basename(urlArquivo.replace(/^armazenamento:/, ""));
  if (!/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(nome)) return null;
  const caminho = path.join(/*turbopackIgnore: true*/ DIRETORIO_UPLOADS, nome);
  return caminho.startsWith(DIRETORIO_UPLOADS + path.sep) ? caminho : null;
}

export async function lerArquivo(urlArquivo: string): Promise<{ dados: Buffer; tipo: string } | null> {
  const caminho = caminhoFisico(urlArquivo);
  if (!caminho) return null;
  try {
    const dados = await fs.readFile(/*turbopackIgnore: true*/ caminho);
    return { dados, tipo: TIPOS[path.extname(caminho).toLowerCase()] ?? "application/octet-stream" };
  } catch {
    return null;
  }
}

export async function excluirArquivo(urlArquivo: string): Promise<void> {
  const caminho = caminhoFisico(urlArquivo);
  if (!caminho) return;
  try {
    await fs.unlink(/*turbopackIgnore: true*/ caminho);
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException)?.code !== "ENOENT") throw erro;
  }
}

export async function esvaziarDiretorio(): Promise<void> {
  try {
    for (const nome of await fs.readdir(/*turbopackIgnore: true*/ DIRETORIO_UPLOADS)) {
      if (nome.startsWith(".")) continue;
      const caminho = path.join(/*turbopackIgnore: true*/ DIRETORIO_UPLOADS, nome);
      if ((await fs.lstat(/*turbopackIgnore: true*/ caminho)).isFile()) await fs.unlink(/*turbopackIgnore: true*/ caminho);
    }
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException)?.code !== "ENOENT") throw erro;
  }
}
