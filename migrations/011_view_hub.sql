-- ============================================================================
-- VIEW hub — unifica vendas (Zoho) + cs_renovacoes_ascensoes (CS) num único
-- "fato vendas" que todas as métricas YAML referenciam como FROM hub.
--
-- Schema esperado pelos YAMLs em contexto/metricas/*.yaml:
--   valor, tipo_venda, assinatura, ano, data_referencia_fechamento_date,
--   closer, sdr, produto, canal_origem, forma_pagamento, cohort_origem
--
-- Mapeamento:
--   vendas → tipo_venda='Nova', assinatura='Assinado' (todas fechadas)
--   cs_renovacoes_ascensoes → tipo='Renovacao'|'Ascensao' via flags booleanas
-- ============================================================================

CREATE OR REPLACE VIEW hub AS
-- Vendas novas (Zoho)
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

-- Renovações + Ascensões (CS)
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
  'Fato unificado vendas — Nova (vendas/Zoho) + Renovacao/Ascensao (cs_renovacoes_ascensoes). '
  'Schema espelha o que as 8 métricas YAML esperam (FROM hub). '
  'Para pipeline aberto (FROM deals) ver migração futura.';
