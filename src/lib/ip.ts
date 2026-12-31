// src/lib/ip.ts
import { isIP } from "node:net";
import { confiarEmProxy } from "./env";

type ComCabecalhos = { headers: Headers | { get(nome: string): string | null } };

export const IP_DESCONHECIDO = "desconhecido";

// Quantos proxies confiáveis acrescentam o IP ao X-Forwarded-For (padrão 1: Nginx, Container Apps,
// App Service, Front Door). Cada proxy ACRESCENTA à direita, então o IP real do cliente é o N-ésimo
// a partir da direita; os valores à esquerda vêm do próprio cliente e podem ser forjados.
function saltosConfiaveis(): number {
  const n = Number(process.env.TRUST_PROXY_HOPS ?? "1");
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 1;
}

function ipValido(valor: string | undefined): string | null {
  const v = (valor ?? "").trim();
  return v.length <= 45 && isIP(v) ? v : null;
}

// Só usa X-Forwarded-For quando TRUST_PROXY=true; caso contrário o cliente poderia escolher o IP
// gravado nos logs e usado no limite de tentativas.
export function obterIp(req: ComCabecalhos): string {
  if (confiarEmProxy()) {
    const encaminhado = req.headers.get("x-forwarded-for");
    if (encaminhado) {
      const lista = encaminhado.split(",");
      const ip = ipValido(lista[lista.length - saltosConfiaveis()]);
      if (ip) return ip;
    }
    const real = ipValido(req.headers.get("x-real-ip") ?? undefined);
    if (real) return real;
  }
  return IP_DESCONHECIDO;
}
