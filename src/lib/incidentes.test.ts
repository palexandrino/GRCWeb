import { describe, expect, it } from "vitest";
import { prazosLgpd, somarDiasUteis } from "./incidentes";

describe("prazos da LGPD em dias úteis (horário de Brasília)", () => {
  it("pula o fim de semana e termina às 23:59:59.999 do último dia útil", () => {
    // Quinta 07/01/2027 10h → sexta, segunda, terça: fim de terça 12/01 (02:59:59.999Z do dia 13).
    expect(somarDiasUteis(new Date("2027-01-07T13:00:00Z"), 3).toISOString()).toBe("2027-01-13T02:59:59.999Z");
    // Sexta 23h em Brasília (sábado 02h UTC) conta a partir da sexta local.
    expect(somarDiasUteis(new Date("2027-01-09T02:00:00Z"), 3).toISOString()).toBe("2027-01-14T02:59:59.999Z");
  });

  it("situação: em avaliação, atrasado, cumprido, não se aplica, prazo em dobro e complemento", () => {
    const base = { dadosPessoais: true, dadosPessoaisDesde: new Date("2027-01-07T13:00:00Z"), riscoRelevante: null, prazoEmDobro: false, comunicadoAnpdEm: null, comunicadoTitularesEm: null };
    expect(prazosLgpd(base, new Date("2027-01-08T12:00:00Z")).anpd?.situacao).toBe("EM_AVALIACAO");
    expect(prazosLgpd(base, new Date("2027-01-14T12:00:00Z")).anpd?.situacao).toBe("ATRASADO");
    expect(prazosLgpd({ ...base, riscoRelevante: false }, new Date("2027-01-14T12:00:00Z")).anpd?.situacao).toBe("NAO_SE_APLICA");
    const comunicado = prazosLgpd({ ...base, riscoRelevante: true, comunicadoAnpdEm: new Date("2027-01-11T15:00:00Z") }, new Date("2027-01-14T12:00:00Z"));
    expect(comunicado.anpd?.situacao).toBe("CUMPRIDO");
    expect(comunicado.titulares?.situacao).toBe("ATRASADO");
    expect(comunicado.complemento).not.toBeNull();
    expect(prazosLgpd({ ...base, prazoEmDobro: true }, new Date("2027-01-14T12:00:00Z")).anpd?.situacao).toBe("EM_AVALIACAO");
    expect(prazosLgpd({ ...base, dadosPessoais: false, dadosPessoaisDesde: null }).aplicavel).toBe(false);
  });
});
