-- ============================================================================
-- VIEW hub v2 — agora inclui o gap do Slack quando Zoho está atrasado.
--
-- Problema resolvido: vendas (Zoho) é fonte autoritativa mas pode estar
-- com sync atrasada por X dias. Enquanto isso, vendas_recentes (Slack)
-- captura tudo em real-time. O VIEW unifica ambas: prefere Zoho quando
-- existe match (lower(nome_lead) ou zoho_id), e adiciona Slack-only como
-- complemento. Mantém o schema esperado pelos YAMLs (FROM hub).
--
-- Semântica:
--   - vendas (Zoho) → tipo='Nova', sempre incluída
--   - vendas_recentes (Slack) → só linhas que NÃO matcham nada em vendas
--     (dedup por lower(nome_lead) OR zoho_id)
--   - cs_renovacoes_ascensoes → como antes
-- ============================================================================

CREATE OR REPLACE VIEW hub AS
-- 1. Vendas novas Zoho (autoritativa)
SELECT
  v.id,
  v.montante::numeric                            AS valor,
  v.receita::numeric                             AS receita,
  'Nova'::text                                   AS tipo_venda,
  'Assinado'::text                               AS assinatura,
  EXTRACT(YEAR FROM v.data_fechamento)::int      AS ano,
  v.data_fechamento                              AS data_referencia_fechamento_date,
  v.data_entrada,
  v.data_agendamento,
  v.data_reuniao,
  v.closer,
  v.sdr,
  v.produto,
  v.funil                                        AS canal_origem,
  v.forma_pagamento,
  NULL::text                                     AS cohort_origem,
  v.funil                                        AS categoria,
  v.nome_lead,
  v.link_zoho,
  'vendas'::text                                 AS source_table
FROM vendas v
WHERE v.data_fechamento IS NOT NULL

UNION ALL

-- 2. Slack-only gap (vendas_recentes sem match em vendas)
SELECT
  vr.id::text                                    AS id,
  vr.montante::numeric                           AS valor,
  vr.receita::numeric                            AS receita,
  'Nova'::text                                   AS tipo_venda,
  'Assinado'::text                               AS assinatura,
  EXTRACT(YEAR FROM vr.data_venda)::int          AS ano,
  vr.data_venda                                  AS data_referencia_fechamento_date,
  vr.data_venda                                  AS data_entrada,
  vr.data_venda                                  AS data_agendamento,
  vr.data_venda                                  AS data_reuniao,
  vr.closer,
  vr.sdr,
  vr.produto,
  vr.categoria                                   AS canal_origem,
  vr.forma_pagamento,
  NULL::text                                     AS cohort_origem,
  vr.categoria,
  vr.nome_lead,
  NULL::text                                     AS link_zoho,
  'vendas_recentes_slack'::text                  AS source_table
FROM vendas_recentes vr
WHERE NOT EXISTS (
  SELECT 1 FROM vendas v2
  WHERE v2.data_fechamento IS NOT NULL
    AND (
      (vr.zoho_id IS NOT NULL AND v2.link_zoho ILIKE '%' || vr.zoho_id || '%')
      OR (vr.nome_lead IS NOT NULL AND lower(trim(v2.nome_lead)) = lower(trim(vr.nome_lead)))
    )
)

UNION ALL

-- 3. Renovações + Ascensões (CS)
SELECT
  c.id,
  c.montante::numeric                            AS valor,
  NULL::numeric                                  AS receita,
  CASE
    WHEN c.e_renovacao THEN 'Renovacao'
    WHEN c.e_ascensao  THEN 'Ascensao'
    ELSE COALESCE(c.tipo_venda, 'Outro')
  END                                            AS tipo_venda,
  COALESCE(c.assinatura, 'Assinado')             AS assinatura,
  COALESCE(c.ano_referencia,
           EXTRACT(YEAR FROM c.data_fechamento)::int) AS ano,
  c.data_fechamento                              AS data_referencia_fechamento_date,
  c.data_fechamento                              AS data_entrada,
  c.data_fechamento                              AS data_agendamento,
  c.data_fechamento                              AS data_reuniao,
  c.vendedora                                    AS closer,
  NULL::text                                     AS sdr,
  c.produto,
  c.source                                       AS canal_origem,
  NULL::text                                     AS forma_pagamento,
  c.guardia                                      AS cohort_origem,
  c.tipo_oportunidade                            AS categoria,
  c.nome_aluno                                   AS nome_lead,
  NULL::text                                     AS link_zoho,
  'cs_renovacoes_ascensoes'::text                AS source_table
FROM cs_renovacoes_ascensoes c
WHERE c.data_fechamento IS NOT NULL
;

COMMENT ON VIEW hub IS
  'Fato unificado vendas: vendas (Zoho, autoritativa) + vendas_recentes (Slack, gap) + cs_renovacoes_ascensoes. '
  'A col source_table indica a origem da linha pra debug. '
  'O gap do Slack é incluído só quando NÃO existe match por zoho_id nem por nome_lead em vendas.';
