-- 022_hub_cs_dedup_cross_source.sql
-- A cs_renovacoes_ascensoes junta 4 fontes na MESMA tabela (csv-import, hub-trilha,
-- slack-atm, slack-renov) com dedup só POR fonte (id). O hub UNIONava todas → a MESMA
-- venda (mesma trilha/produto/montante/mês) era contada 2-4× (ex.: thais valentim
-- Ascensão R$99.869 em csv+hub+slack = 3×). Inflação medida ≥ R$2,08M (~11%) na receita CS.
--
-- Fix (read-side, aditivo): o ramo CS do hub passa a DEDUPLICAR cross-source via
-- DISTINCT ON (nome_norm, produto_canônico, montante, mês), mantendo 1 linha por venda
-- real com PRIORIDADE DE FONTE: hub-trilha (sistema de registro CS) > slack-atm >
-- slack-renov > csv-import (só histórico). Decisão do usuário 2026-06-12.
--
-- NÃO altera dados crus. Idempotente.

BEGIN;

CREATE OR REPLACE VIEW hub AS
WITH
alias_map AS (
  SELECT f_unaccent_lower(alias) AS k, min(usuario_id) AS usuario_id
  FROM usuario_aliases WHERE alias IS NOT NULL GROUP BY 1
),
nome_map AS (
  SELECT f_unaccent_lower(nome) AS k, min(id) AS id
  FROM usuarios WHERE nome IS NOT NULL GROUP BY 1
),
base AS (
  -- ramo 1: vendas (Zoho)
  SELECT v.id,
         v.montante::numeric AS valor, v.receita::numeric AS receita,
         'Nova'::text AS tipo_venda, 'Assinado'::text AS assinatura,
         EXTRACT(year FROM v.data_fechamento)::integer AS ano,
         v.data_fechamento AS data_referencia_fechamento_date,
         v.data_entrada, v.data_agendamento, v.data_reuniao,
         v.closer, v.sdr, v.produto, v.funil AS canal_origem, v.forma_pagamento,
         NULL::text AS cohort_origem, v.funil AS categoria,
         v.nome_lead, v.link_zoho, 'vendas'::text AS source_table,
         v.closer_id::text AS closer_id, v.sdr_id::text AS sdr_id
  FROM vendas v
  WHERE v.data_fechamento IS NOT NULL

  UNION ALL

  -- ramo 2: vendas_recentes (Slack #novas-vendas)
  SELECT vr.id::text AS id,
         vr.montante AS valor, vr.receita,
         COALESCE(f_tipo_venda_canonico(vr.categoria), 'Nova') AS tipo_venda,
         'Assinado'::text AS assinatura,
         EXTRACT(year FROM vr.data_venda)::integer AS ano,
         vr.data_venda AS data_referencia_fechamento_date,
         vr.data_venda AS data_entrada, vr.data_venda AS data_agendamento, vr.data_venda AS data_reuniao,
         vr.closer, vr.sdr, vr.produto, vr.categoria AS canal_origem, vr.forma_pagamento,
         NULL::text AS cohort_origem, vr.categoria,
         vr.nome_lead, NULL::text AS link_zoho, 'vendas_recentes_slack'::text AS source_table,
         NULL::text AS closer_id, NULL::text AS sdr_id
  FROM vendas_recentes vr
  WHERE NOT (EXISTS (
    SELECT 1 FROM vendas v2
    WHERE v2.data_fechamento IS NOT NULL
      AND (vr.zoho_id IS NOT NULL AND v2.link_zoho ~~* (('%'::text || vr.zoho_id) || '%'::text)
        OR vr.nome_lead IS NOT NULL AND lower(TRIM(BOTH FROM v2.nome_lead)) = lower(TRIM(BOTH FROM vr.nome_lead)))))

  UNION ALL

  -- ramo 3: cs_renovacoes_ascensoes — DEDUPLICADO cross-source (1 linha por venda real)
  SELECT c.id,
         c.montante::numeric AS valor, NULL::numeric AS receita,
         CASE
           WHEN c.e_renovacao THEN 'Renovacao'::text
           WHEN c.e_ascensao  THEN 'Ascensao'::text
           ELSE COALESCE(f_tipo_venda_canonico(c.tipo_venda), 'Nova'::text)
         END AS tipo_venda,
         COALESCE(c.assinatura, 'Assinado'::text) AS assinatura,
         COALESCE(c.ano_referencia, EXTRACT(year FROM c.data_fechamento)::integer) AS ano,
         c.data_fechamento AS data_referencia_fechamento_date,
         c.data_fechamento AS data_entrada, c.data_fechamento AS data_agendamento, c.data_fechamento AS data_reuniao,
         c.vendedora AS closer, NULL::text AS sdr, c.produto,
         c.source AS canal_origem, NULL::text AS forma_pagamento,
         c.guardia AS cohort_origem, c.tipo_oportunidade AS categoria,
         c.nome_aluno AS nome_lead, NULL::text AS link_zoho, 'cs_renovacoes_ascensoes'::text AS source_table,
         NULL::text AS closer_id, NULL::text AS sdr_id
  FROM (
    SELECT DISTINCT ON (
             f_unaccent_lower(cc.nome_aluno), f_produto_canonico(cc.produto),
             cc.montante, date_trunc('month', cc.data_fechamento)) cc.*
    FROM cs_renovacoes_ascensoes cc
    WHERE cc.data_fechamento IS NOT NULL
    ORDER BY
      f_unaccent_lower(cc.nome_aluno), f_produto_canonico(cc.produto),
      cc.montante, date_trunc('month', cc.data_fechamento),
      CASE cc.source                          -- prioridade de fonte
        WHEN 'hub-trilha' THEN 1
        WHEN 'slack-atm'     THEN 2
        WHEN 'slack-renov'   THEN 3
        WHEN 'csv-import'    THEN 4
        ELSE 5
      END
  ) c
)
SELECT
  b.id, b.valor, b.receita, b.tipo_venda, b.assinatura, b.ano,
  b.data_referencia_fechamento_date, b.data_entrada, b.data_agendamento, b.data_reuniao,
  COALESCE(cu.nome, NULLIF(f_pessoa_clean(b.closer), ''), 'Não atribuído') AS closer,
  COALESCE(su.nome, NULLIF(f_pessoa_clean(b.sdr), ''))                     AS sdr,
  f_produto_canonico(b.produto) AS produto,
  b.canal_origem, b.forma_pagamento, b.cohort_origem, b.categoria,
  b.nome_lead, b.link_zoho, b.source_table,
  b.closer AS closer_raw, b.sdr AS sdr_raw,
  COALESCE(cal.usuario_id, cn.id, b.closer_id) AS closer_id,
  COALESCE(sal.usuario_id, sn.id, b.sdr_id)    AS sdr_id,
  b.produto AS produto_raw
FROM base b
LEFT JOIN alias_map cal ON cal.k = f_unaccent_lower(f_pessoa_clean(b.closer))
LEFT JOIN nome_map  cn  ON cn.k  = f_unaccent_lower(f_pessoa_clean(b.closer))
LEFT JOIN usuarios  cu  ON cu.id = COALESCE(cal.usuario_id, cn.id, b.closer_id)
LEFT JOIN alias_map sal ON sal.k = f_unaccent_lower(f_pessoa_clean(b.sdr))
LEFT JOIN nome_map  sn  ON sn.k  = f_unaccent_lower(f_pessoa_clean(b.sdr))
LEFT JOIN usuarios  su  ON su.id = COALESCE(sal.usuario_id, sn.id, b.sdr_id);

COMMIT;
