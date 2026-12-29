import { describe, expect, it } from "vitest";
import { avaliarPerfilSso, lerConfigSso, provedoresSso, type ConfigSso } from "./sso";

const TENANT = "11111111-1111-1111-1111-111111111111";
const base: ConfigSso = {
  entraTenantId: TENANT,
  grupoAdmin: "grp-admin",
  grupoAuditor: "grp-auditor",
  grupoAcesso: undefined,
  dominiosPermitidos: [],
  aceitarMfaDoProvedor: true,
  mfaGarantidoEntra: false,
};
const entra = (extra: Record<string, unknown> = {}) => ({
  tid: TENANT,
  oid: "oid-1",
  preferred_username: "Pessoa@Exemplo.test",
  name: "Pessoa Teste",
  groups: [],
  ...extra,
});

describe("SSO Entra ID", () => {
  it("recusa token de outro tenant", () => {
    const r = avaliarPerfilSso("azure-ad", entra({ tid: "outro" }), base);
    expect(r.ok).toBe(false);
  });

  it("define o perfil pelo grupo, com ADMIN acima de AUDITOR", () => {
    const user = avaliarPerfilSso("azure-ad", entra(), base);
    const auditor = avaliarPerfilSso("azure-ad", entra({ groups: ["grp-auditor"] }), base);
    const admin = avaliarPerfilSso("azure-ad", entra({ groups: ["grp-auditor", "grp-admin"] }), base);
    expect(user.ok && user.papel).toBe("USER");
    expect(auditor.ok && auditor.papel).toBe("AUDITOR");
    expect(admin.ok && admin.papel).toBe("ADMIN");
    expect(user.ok && user.email).toBe("pessoa@exemplo.test");
  });

  it("com grupo de acesso definido, quem está fora não entra", () => {
    const cfg = { ...base, grupoAcesso: "grp-grcweb" };
    expect(avaliarPerfilSso("azure-ad", entra(), cfg).ok).toBe(false);
    expect(avaliarPerfilSso("azure-ad", entra({ groups: ["grp-grcweb"] }), cfg).ok).toBe(true);
  });

  it("recusa token sem a lista de grupos (excesso de grupos)", () => {
    const r = avaliarPerfilSso("azure-ad", entra({ groups: undefined, _claim_names: { groups: "src1" } }), base);
    expect(r.ok).toBe(false);
  });

  it("MFA do provedor: amr com mfa, ou acesso condicional declarado", () => {
    const semMfa = avaliarPerfilSso("azure-ad", entra({ amr: ["pwd"] }), base);
    const comMfa = avaliarPerfilSso("azure-ad", entra({ amr: ["pwd", "mfa"] }), base);
    const garantido = avaliarPerfilSso("azure-ad", entra(), { ...base, mfaGarantidoEntra: true });
    const naoAceito = avaliarPerfilSso("azure-ad", entra({ amr: ["mfa"] }), { ...base, aceitarMfaDoProvedor: false });
    expect(semMfa.ok && semMfa.mfaDoProvedor).toBe(false);
    expect(comMfa.ok && comMfa.mfaDoProvedor).toBe(true);
    expect(garantido.ok && garantido.mfaDoProvedor).toBe(true);
    expect(naoAceito.ok && naoAceito.mfaDoProvedor).toBe(false);
  });

  it("respeita a lista de domínios permitidos", () => {
    const cfg = { ...base, dominiosPermitidos: ["empresa.test"] };
    expect(avaliarPerfilSso("azure-ad", entra(), cfg).ok).toBe(false);
    expect(avaliarPerfilSso("azure-ad", entra({ preferred_username: "a@empresa.test" }), cfg).ok).toBe(true);
  });
});

describe("SSO Google", () => {
  const google = (extra: Record<string, unknown> = {}) => ({
    sub: "sub-1",
    email: "pessoa@empresa.test",
    email_verified: true,
    hd: "empresa.test",
    name: "Pessoa",
    ...extra,
  });

  it("exige e-mail verificado", () => {
    expect(avaliarPerfilSso("google", google({ email_verified: false }), base).ok).toBe(false);
  });

  it("com domínios definidos, exige hd do Workspace (conta pessoal não entra)", () => {
    const cfg = { ...base, dominiosPermitidos: ["empresa.test"] };
    expect(avaliarPerfilSso("google", google(), cfg).ok).toBe(true);
    expect(avaliarPerfilSso("google", google({ hd: undefined, email: "pessoa@gmail.test" }), cfg).ok).toBe(false);
    expect(avaliarPerfilSso("google", google({ hd: "outra.test" }), cfg).ok).toBe(false);
  });

  it("não define perfil nem MFA pelo Google", () => {
    const r = avaliarPerfilSso("google", google(), base);
    expect(r.ok && r.papel).toBeUndefined();
    expect(r.ok && r.mfaDoProvedor).toBe(false);
  });
});

describe("configuração", () => {
  it("liga só os provedores com variáveis completas e recusa tenant genérico", () => {
    expect(provedoresSso({}).length).toBe(0);
    expect(provedoresSso({ AZURE_AD_CLIENT_ID: "a", AZURE_AD_CLIENT_SECRET: "b", AZURE_AD_TENANT_ID: "common" }).length).toBe(0);
    expect(provedoresSso({ AZURE_AD_CLIENT_ID: "a", AZURE_AD_CLIENT_SECRET: "b", AZURE_AD_TENANT_ID: TENANT }).map((p) => p.id)).toEqual(["azure-ad"]);
    expect(provedoresSso({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }).map((p) => p.id)).toEqual(["google"]);
  });

  it("lê domínios em minúsculas e o padrão do MFA do provedor", () => {
    const cfg = lerConfigSso({ SSO_DOMINIOS_PERMITIDOS: " Empresa.test, outra.test " });
    expect(cfg.dominiosPermitidos).toEqual(["empresa.test", "outra.test"]);
    expect(cfg.aceitarMfaDoProvedor).toBe(true);
    expect(cfg.mfaGarantidoEntra).toBe(false);
  });
});
