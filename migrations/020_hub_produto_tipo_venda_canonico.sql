-- 020_hub_produto_tipo_venda_canonico.sql
-- Padrão de identidade/canonicalização (docs/padrao-identidade-slack-2026-06-10.md §7):
-- o mesmo anti-padrão de pessoas vale p/ PRODUTO e TIPO_VENDA — existe taxonomia
-- canônica, mas cada fonte grava texto livre (PDA Pro/PDA PRO/AUR; Novo cliente/
-- Nova venda; Sócio·2ª Cadeira/Migração). Estudo 2026-06-11.
--
-- Esta migration centraliza o mapeamento em DUAS funções e aplica no hub (aditivo,
-- regressão-zero): produto vira canônico, produto_raw preserva o original;
-- tipo_venda passa a usar o mapeador único nos ramos Slack/CS.
--
-- Dimensão canônica de produto = os 5 oficiais do Hub da Trilha (tabela `produtos`):
--   PDA Starter · PDA Pro · Mentoria Semestral · Mentoria Anual · Aurora
-- Taxonomia canônica de tipo_venda = {Nova, Renovacao, Ascensao}.
--
-- Idempotente.

BEGIN;

-- 1) Mapeador canônico de PRODUTO (5 oficiais; preserva desconhecido; vazio→NULL)
CREATE OR REPLACE FUNCTION f_produto_canonico(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p IS NULL OR btrim(p) = ''                              THEN NULL
    WHEN f_unaccent_lower(btrim(p)) LIKE 'pda starter%'          THEN 'PDA Starter'
    WHEN f_unaccent_lower(btrim(p)) LIKE 'pda pro%'              THEN 'PDA Pro'
    WHEN f_unaccent_lower(btrim(p)) = 'atm'
      OR f_unaccent_lower(btrim(p)) LIKE 'aurora%'            THEN 'Aurora'
    WHEN f_unaccent_lower(btrim(p)) LIKE '%anual%'               THEN 'Mentoria Anual'
    WHEN f_unaccent_lower(btrim(p)) LIKE '%semestral%'           THEN 'Mentoria Semestral'
    ELSE btrim(p)   -- desconhecido (ex.: 'Opção 1') preservado p/ não inventar
  END
$$;

-- 2) Mapeador canônico de TIPO_VENDA ({Nova,Renovacao,Ascensao}; vazio/desconhecido→NULL)
--    Cobre os vocabulários medidos: Novo cliente/Nova venda/Nova; Renovação/renovacao/
--    renovacao_atm; Ascensão/Migração PDA/Sócio·2ª Cadeira/PDA→AUR.
CREATE OR REPLACE FUNCTION f_tipo_venda_canonico(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p IS NULL OR btrim(p) = ''                THEN NULL
    WHEN f_unaccent_lower(p) LIKE '%renova%'       THEN 'Renovacao'
    WHEN f_unaccent_lower(p) LIKE '%ascens%'
      OR f_unaccent_lower(p) LIKE '%migra%'
      OR f_unaccent_lower(p) LIKE '%cadeira%'        THEN 'Ascensao'  -- "2ª cadeira"; NÃO "socio" (comercial Sócio/Membro = Nova)
    WHEN f_unaccent_lower(p) LIKE 'nov%'           THEN 'Nova'   -- Nova / Nova venda / Novo cliente
    ELSE NULL
  END
$$;

-- 3) hub: produto canônico (+ produto_raw) e tipo_venda via mapeador único nos ramos
--    Slack/CS. Mantém toda a resolução de closer/sdr da 018.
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
  -- ramo 1: vendas (Zoho) — Aquisição (won deals)
  SELECT v.id,
         v.montante::numeric AS valor,
         v.receita::numeric AS receita,
         'Nova'::text AS tipo_venda,
         'Assinado'::text AS assinatura,
         EXTRACT(year FROM v.data_fechamento)::integer AS ano,
         v.data_fechamento AS data_referencia_fechamento_date,
         v.data_entrada, v.data_agendamento, v.data_reuniao,
         v.closer, v.sdr, v.produto,
         v.funil AS canal_origem, v.forma_pagamento,
         NULL::text AS cohort_origem, v.funil AS categoria,
         v.nome_lead, v.link_zoho, 'vendas'::text AS source_table,
         v.closer_id::text AS closer_id, v.sdr_id::text AS sdr_id
  FROM vendas v
  WHERE v.data_fechamento IS NOT NULL

  UNION ALL

  -- ramo 2: vendas_recentes (Slack #novas-vendas) — tipo_venda via mapeador (default Nova:
  -- é o canal de vendas novas; categoria vazia em ~676 linhas)
  SELECT vr.id::text AS id,
         vr.montante AS valor, vr.receita,
         COALESCE(f_tipo_venda_canonico(vr.categoria), 'Nova') AS tipo_venda,
         'Assinado'::text AS assinatura,
         EXTRACT(year FROM vr.data_venda)::integer AS ano,
         vr.data_venda AS data_referencia_fechamento_date,
         vr.data_venda AS data_entrada, vr.data_venda AS data_agendamento, vr.data_venda AS data_reuniao,
         vr.closer, vr.sdr, vr.produto,
         vr.categoria AS canal_origem, vr.forma_pagamento,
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

  -- ramo 3: cs_renovacoes_ascensoes — flags e_renovacao/e_ascensao são confiáveis;
  -- senão, mapeador único sobre tipo_venda (Nova venda→Nova, Migração→Ascensao).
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
  FROM cs_renovacoes_ascensoes c
  WHERE c.data_fechamento IS NOT NULL
)
SELECT
  b.id, b.valor, b.receita, b.tipo_venda, b.assinatura, b.ano,
  b.data_referencia_fechamento_date, b.data_entrada, b.data_agendamento, b.data_reuniao,
  COALESCE(cu.nome, NULLIF(f_pessoa_clean(b.closer), ''), 'Não atribuído') AS closer,
  COALESCE(su.nome, NULLIF(f_pessoa_clean(b.sdr), ''))                     AS sdr,
  f_produto_canonico(b.produto) AS produto,            -- canônico (5 oficiais)
  b.canal_origem, b.forma_pagamento, b.cohort_origem, b.categoria,
  b.nome_lead, b.link_zoho, b.source_table,
  b.closer AS closer_raw,
  b.sdr    AS sdr_raw,
  COALESCE(cal.usuario_id, cn.id, b.closer_id) AS closer_id,
  COALESCE(sal.usuario_id, sn.id, b.sdr_id)    AS sdr_id,
  b.produto AS produto_raw                              -- original preservado
FROM base b
LEFT JOIN alias_map cal ON cal.k = f_unaccent_lower(f_pessoa_clean(b.closer))
LEFT JOIN nome_map  cn  ON cn.k  = f_unaccent_lower(f_pessoa_clean(b.closer))
LEFT JOIN usuarios  cu  ON cu.id = COALESCE(cal.usuario_id, cn.id, b.closer_id)
LEFT JOIN alias_map sal ON sal.k = f_unaccent_lower(f_pessoa_clean(b.sdr))
LEFT JOIN nome_map  sn  ON sn.k  = f_unaccent_lower(f_pessoa_clean(b.sdr))
LEFT JOIN usuarios  su  ON su.id = COALESCE(sal.usuario_id, sn.id, b.sdr_id);

COMMIT;

-- PARIDADE (após aplicar):
--   SELECT count(*) FROM hub;                              -- 1442 (inalterado)
--   SELECT produto, count(*) FROM hub GROUP BY 1 ORDER BY 2 DESC;   -- 5 oficiais + NULL + 'Opção 1'
--   SELECT tipo_venda, count(*) FROM hub GROUP BY 1 ORDER BY 2 DESC; -- {Nova,Renovacao,Ascensao}
