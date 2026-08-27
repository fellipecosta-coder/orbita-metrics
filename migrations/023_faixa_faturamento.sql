-- 023_faixa_faturamento.sql
-- Pré-requisito do PRD "Aba CRO: funil por dono + recortes" (§5.1).
-- `faturamento` (leads/agendamentos/vendas) é texto livre = LABEL de range do
-- Typeform ("10 mil a 20 mil mensal", "Até 10 mil mensal", "Acima de 150 mil
-- mensal"). Esta função normaliza pro bucket canônico (escada fixa), pra UI agrupar.
--
-- Buckets (ordem canônica p/ a UI):
--   Até 10k < 10–20k < 20–30k < 30–50k < 50–70k < 70–150k < 150k+
--   Não informado (vazio / "não faturo" / "não informado")
--   Outro (fora da escada — não deve acontecer p/ a amostra conhecida do Typeform)
--
-- Idempotente.

CREATE OR REPLACE FUNCTION f_faixa_faturamento(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN t = '' THEN 'Não informado'
    WHEN t LIKE '%nao informado%'                          THEN 'Não informado'
    WHEN t LIKE '%nao faturo%' OR t LIKE '%ainda nao%'      THEN 'Não informado'
    WHEN t LIKE '%acima de 150%' OR t LIKE '%150 mil+%'
      OR t LIKE '%mais de 150%' OR t LIKE '%150k+%'         THEN '150k+'
    WHEN t LIKE '%70%150%'                                  THEN '70–150k'  -- "70 mil a 150 mil"
    WHEN t LIKE '%50%70%' OR t = '-70k'                     THEN '50–70k'
    WHEN t LIKE '%30%50%'                                   THEN '30–50k'
    WHEN t LIKE '%20%30%'                                   THEN '20–30k'
    WHEN t LIKE '%10%20%'                                   THEN '10–20k'   -- "10 mil a/e 20 mil"
    WHEN t LIKE '%ate 10%' OR t LIKE '%10 mil mensal%'      THEN 'Até 10k'
    ELSE 'Outro'
  END
  FROM (SELECT f_unaccent_lower(btrim(coalesce(p, ''))) AS t) s
$$;

-- (opcional) índices funcionais p/ os recortes — comentados; ativar se a aba ficar lenta:
-- CREATE INDEX IF NOT EXISTS idx_agendamentos_faixa ON agendamentos (f_faixa_faturamento(faturamento));
-- CREATE INDEX IF NOT EXISTS idx_leads_faixa        ON leads (f_faixa_faturamento(faturamento));
