// Extrai a mensagem de um erro capturado em catch, que o TypeScript tipa como unknown.
export function mensagemDeErro(err: unknown, padrao = "Erro inesperado."): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return padrao;
}
