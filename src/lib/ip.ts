// src/lib/ip.ts
import { confiarEmProxy } from "./env";

type ComCabecalhos = { headers: Headers | { get(nome: string): string | null } };

// Só usa X-Forwarded-For quando TRUST_PROXY=true; caso contrário o cliente poderia escolher o IP gravado nos logs.
export function obterIp(req: ComCabecalhos): string {
  if (confiarEmProxy()) {
    const encaminhado = req.headers.get("x-forwarded-for");
    if (encaminhado) return encaminhado.split(",")[0].trim().slice(0, 64);
    const real = req.headers.get("x-real-ip");
    if (real) return real.trim().slice(0, 64);
  }
  return "desconhecido";
}
