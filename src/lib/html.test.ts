import { describe, expect, it } from "vitest";
import { escaparHtml } from "./html";
import { mensagemDeErro } from "./erro";

describe("escaparHtml", () => {
  it("neutraliza tags e atributos", () => {
    expect(escaparHtml(`<img src=x onerror="alert('1')">`)).toBe("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;");
    expect(escaparHtml(null)).toBe("");
    expect(escaparHtml("a & b")).toBe("a &amp; b");
  });
});

describe("mensagemDeErro", () => {
  it("usa a mensagem do Error ou o texto padrão", () => {
    expect(mensagemDeErro(new Error("falhou"))).toBe("falhou");
    expect(mensagemDeErro("texto")).toBe("texto");
    expect(mensagemDeErro({}, "padrão")).toBe("padrão");
  });
});
