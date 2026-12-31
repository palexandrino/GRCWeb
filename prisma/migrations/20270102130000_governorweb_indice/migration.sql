-- No máximo um achado de métrica aberto por mapeamento (sincronizações repetidas ou em paralelo
-- não duplicam). Em migração separada: o valor novo do enum (METRICA) só pode ser usado depois
-- que a migração que o criou foi confirmada.
CREATE UNIQUE INDEX "Achado_metrica_aberto_key" ON "Achado"("mapeamentoMetricaId") WHERE "origem" = 'METRICA' AND "status" <> 'ENCERRADO';
