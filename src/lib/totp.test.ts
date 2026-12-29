import { describe, expect, it } from "vitest";
import { generate } from "otplib";
import { novoSegredoTotp, verificarTotp } from "./totp";

describe("TOTP", () => {
  it("aceita o código atual e recusa o mesmo código de novo (replay)", async () => {
    const segredo = novoSegredoTotp();
    const codigo = await generate({ secret: segredo });
    const passo = await verificarTotp(segredo, codigo);
    expect(passo).not.toBeNull();
    expect(await verificarTotp(segredo, codigo, passo)).toBeNull();
  });

  it("recusa formato inválido e código errado", async () => {
    const segredo = novoSegredoTotp();
    expect(await verificarTotp(segredo, "12345")).toBeNull();
    expect(await verificarTotp(segredo, "abcdef")).toBeNull();
    const certo = await generate({ secret: segredo });
    const errado = String((Number(certo) + 1) % 1_000_000).padStart(6, "0");
    expect(await verificarTotp(segredo, errado)).toBeNull();
  });
});
