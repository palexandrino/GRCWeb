import { describe, expect, it } from "vitest";
import { corpoEmailRevisao } from "./email";

describe("e-mail de revisão", () => {
  it("escapa HTML vindo do usuário e mostra o parecer na rejeição", () => {
    const { assunto, html } = corpoEmailRevisao({
      decisao: "REJEITAR",
      nomeArquivo: "<script>x</script>.pdf",
      nomeControle: "Backup diário",
      parecer: "Falta a <b>assinatura</b>",
      nomeRevisor: "Auditor",
    });
    expect(assunto).toContain("rejeitada");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;b&gt;assinatura&lt;/b&gt;");
  });

  it("na aprovação, informa que a evidência virou a vigente", () => {
    const { html } = corpoEmailRevisao({ decisao: "APROVAR", nomeArquivo: "a.pdf", nomeControle: "C", parecer: null, nomeRevisor: "R" });
    expect(html).toContain("vigente");
    expect(html).not.toContain("Parecer:");
  });
});
