-- 018_hub_closer_canonico.sql
-- Auditoria dbguard 2026-06-10 (docs/auditoria-dbguard-banco-2026-06-10.md), achado P0-1.
--
-- Problema: a VIEW `hub` entrega `closer`/`sdr` como TEXTO CRU. A mesma pessoa
-- aparece fragmentada por fonte (ex.: "Helena Bracco"=182 em vendas, "Helena"=159 no
-- Slack, "Helena (comercial)"=13 no CS → 354 reais mostrados como 182), distorcendo
-- os rankings por closer (aba CRO).
--
-- Correção (ADITIVA, regressão-zero):
--   1) Completa `usuario_aliases` com os apelidos faltantes (idempotente).
--   2) Redefine `hub` resolvendo closer/sdr ao nome CANÔNICO de `usuarios` via
--      usuario_aliases → usuarios.nome → closer_id (nessa ordem), usando a função
--      `f_unaccent_lower` (mesma dos índices _norm). Mantém o texto cru em
--      `closer_raw`/`sdr_raw` e adiciona `closer_id`/`sdr_id`.
--   3) Canonicaliza `tipo_venda` no ramo CS (vazamento medido: "Nova venda"=13 → Nova,
--      "Migração PDA Pro"=1 → Ascensao [decisão PO 2026-06-10]).
--
-- As 20 primeiras colunas mantêm nome/ordem/tipo (CREATE OR REPLACE seguro);
-- closer_raw/sdr_raw/closer_id/sdr_id são apêndice. Totais NÃO mudam (só o rótulo
-- de agrupamento) — ver query de paridade no rodapé.
--
-- Idempotente: pode rodar mais de uma vez.

BEGIN;

-- 1) Apelidos faltantes (medidos ao vivo). alias é UNIQUE → ON CONFLICT DO NOTHING.
INSERT INTO usuario_aliases (alias, usuario_id) VALUES
  ('Helena',               '6001041000010905005'),  -- Helena Bracco (Slack)
  ('Helena (comercial)',   '6001041000010905005'),  -- Helena Bracco (CS)
  ('Marina',              '6001041000071977104'),  -- Marina Rocha (Slack)
  ('Marina (comercial)',  '6001041000071977104'),  -- Marina Rocha (CS)
  ('Júlia (comercial)', '6001041000063124001'),  -- Julia Rocha (CS)
  ('Bianca',         '6001041000138136001')   -- Bianca Teixeira (SDR, forma curta — UID U0E88F11604)
ON CONFLICT (alias) DO NOTHING;

-- 1b) f_pessoa_clean: remove mention Slack (<@UID|Nome>, <#..>), HTML escapado
--     (&lt;@&gt;) e colapsa espaços. O bot emite "<@U0FE2DD58B0|Helena Bracco>" e às
--     vezes o texto vem com o mention colado ("Helena Bracco <@U06...>") ou escapado.
--     Torna a resolução resiliente a essa contaminação. Veja
--     docs/padrao-identidade-slack-2026-06-10.md.
CREATE OR REPLACE FUNCTION f_pessoa_clean(p_txt text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(
    regexp_replace(
      replace(replace(replace(coalesce(p_txt, ''), '&lt;', '<'), '&gt;', '>'), '&amp;', '&'),
      '<[@#][^>]*>', ' ', 'g'),
    '\s+', ' ', 'g'))
$$;

-- 2) hub canônico
CREATE OR REPLACE VIEW hub AS
WITH
-- mapas normalizados (GROUP BY evita fan-out quando dois apelidos/nomes colidem
-- sob f_unaccent_lower apontando p/ ids diferentes — escolhe um determinístico)
alias_map AS (
  SELECT f_unaccent_lower(alias) AS k, min(usuario_id) AS usuario_id
  FROM usuario_aliases
  WHERE alias IS NOT NULL
  GROUP BY 1
),
nome_map AS (
  SELECT f_unaccent_lower(nome) AS k, min(id) AS id
  FROM usuarios
  WHERE nome IS NOT NULL
  GROUP BY 1
),
base AS (
  -- ramo 1: vendas (Zoho) — única fonte com closer_id/sdr_id
  SELECT v.id,
         v.montante::numeric AS valor,
         v.receita::numeric AS receita,
         'Nova'::text AS tipo_venda,
         'Assinado'::text AS assinatura,
         EXTRACT(year FROM v.data_fechamento)::integer AS ano,
         v.data_fechamento AS data_referencia_fechamento_date,
         v.data_entrada,
         v.data_agendamento,
         v.data_reuniao,
         v.closer,
         v.sdr,
         v.produto,
         v.funil AS canal_origem,
         v.forma_pagamento,
         NULL::text AS cohort_origem,
         v.funil AS categoria,
         v.nome_lead,
         v.link_zoho,
         'vendas'::text AS source_table,
         v.closer_id::text AS closer_id,
         v.sdr_id::text AS sdr_id
  FROM vendas v
  WHERE v.data_fechamento IS NOT NULL

  UNION ALL

  -- ramo 2: vendas_recentes (Slack) — só texto, sem *_id
  SELECT vr.id::text AS id,
         vr.montante AS valor,
         vr.receita,
         COALESCE(NULLIF(
           CASE
             WHEN vr.categoria ~~* '%Ascens%'::text THEN 'Ascensao'::text
             WHEN vr.categoria ~~* '%Renova%'::text THEN 'Renovacao'::text
             WHEN vr.categoria ~~* '%Nova%'::text   THEN 'Nova'::text
             ELSE NULL::text
           END, ''::text), 'Nova'::text) AS tipo_venda,
         'Assinado'::text AS assinatura,
         EXTRACT(year FROM vr.data_venda)::integer AS ano,
         vr.data_venda AS data_referencia_fechamento_date,
         vr.data_venda AS data_entrada,
         vr.data_venda AS data_agendamento,
         vr.data_venda AS data_reuniao,
         vr.closer,
         vr.sdr,
         vr.produto,
         vr.categoria AS canal_origem,
         vr.forma_pagamento,
         NULL::text AS cohort_origem,
         vr.categoria,
         vr.nome_lead,
         NULL::text AS link_zoho,
         'vendas_recentes_slack'::text AS source_table,
         NULL::text AS closer_id,
         NULL::text AS sdr_id
  FROM vendas_recentes vr
  WHERE NOT (EXISTS (
    SELECT 1 FROM vendas v2
    WHERE v2.data_fechamento IS NOT NULL
      AND (vr.zoho_id IS NOT NULL AND v2.link_zoho ~~* (('%'::text || vr.zoho_id) || '%'::text)
        OR vr.nome_lead IS NOT NULL AND lower(TRIM(BOTH FROM v2.nome_lead)) = lower(TRIM(BOTH FROM vr.nome_lead)))))

  UNION ALL

  -- ramo 3: cs_renovacoes_ascensoes (CS) — só texto; tipo_venda ELSE canonicalizado
  SELECT c.id,
         c.montante::numeric AS valor,
         NULL::numeric AS receita,
         CASE
           WHEN c.e_renovacao THEN 'Renovacao'::text
           WHEN c.e_ascensao  THEN 'Ascensao'::text
           ELSE CASE
             WHEN c.tipo_venda ILIKE '%migra%'  THEN 'Ascensao'::text   -- "Migração PDA Pro" (PO 2026-06-10)
             WHEN c.tipo_venda ILIKE '%ascens%' THEN 'Ascensao'::text
             WHEN c.tipo_venda ILIKE '%renova%' THEN 'Renovacao'::text
             WHEN c.tipo_venda ILIKE 'nova%'    THEN 'Nova'::text        -- "Nova venda" → Nova
             ELSE COALESCE(c.tipo_venda, 'Outro'::text)
           END
         END AS tipo_venda,
         COALESCE(c.assinatura, 'Assinado'::text) AS assinatura,
         COALESCE(c.ano_referencia, EXTRACT(year FROM c.data_fechamento)::integer) AS ano,
         c.data_fechamento AS data_referencia_fechamento_date,
         c.data_fechamento AS data_entrada,
         c.data_fechamento AS data_agendamento,
         c.data_fechamento AS data_reuniao,
         c.vendedora AS closer,
         NULL::text AS sdr,
         c.produto,
         c.source AS canal_origem,
         NULL::text AS forma_pagamento,
         c.guardia AS cohort_origem,
         c.tipo_oportunidade AS categoria,
         c.nome_aluno AS nome_lead,
         NULL::text AS link_zoho,
         'cs_renovacoes_ascensoes'::text AS source_table,
         NULL::text AS closer_id,
         NULL::text AS sdr_id
  FROM cs_renovacoes_ascensoes c
  WHERE c.data_fechamento IS NOT NULL
)
SELECT
  b.id,
  b.valor,
  b.receita,
  b.tipo_venda,
  b.assinatura,
  b.ano,
  b.data_referencia_fechamento_date,
  b.data_entrada,
  b.data_agendamento,
  b.data_reuniao,
  -- closer/sdr CANÔNICOS (resolvidos): alias → nome direto → closer_id; fallback = texto limpo
  COALESCE(cu.nome, NULLIF(f_pessoa_clean(b.closer), ''), 'Não atribuído') AS closer,
  COALESCE(su.nome, NULLIF(f_pessoa_clean(b.sdr), ''))                     AS sdr,
  b.produto,
  b.canal_origem,
  b.forma_pagamento,
  b.cohort_origem,
  b.categoria,
  b.nome_lead,
  b.link_zoho,
  b.source_table,
  -- apêndice (rastreabilidade + chave estável)
  b.closer AS closer_raw,
  b.sdr    AS sdr_raw,
  COALESCE(cal.usuario_id, cn.id, b.closer_id) AS closer_id,
  COALESCE(sal.usuario_id, sn.id, b.sdr_id)    AS sdr_id
FROM base b
LEFT JOIN alias_map cal ON cal.k = f_unaccent_lower(f_pessoa_clean(b.closer))
LEFT JOIN nome_map  cn  ON cn.k  = f_unaccent_lower(f_pessoa_clean(b.closer))
LEFT JOIN usuarios  cu  ON cu.id = COALESCE(cal.usuario_id, cn.id, b.closer_id)
LEFT JOIN alias_map sal ON sal.k = f_unaccent_lower(f_pessoa_clean(b.sdr))
LEFT JOIN nome_map  sn  ON sn.k  = f_unaccent_lower(f_pessoa_clean(b.sdr))
LEFT JOIN usuarios  su  ON su.id = COALESCE(sal.usuario_id, sn.id, b.sdr_id);

COMMIT;

-- ───────────────────────────────────────────────────────────────────────────
-- PARIDADE (rodar após aplicar; deve bater com o pré-estado):
--   SELECT count(*) FROM hub;                         -- esperado: 1442 (inalterado)
--   SELECT closer, count(*) FROM hub WHERE closer ILIKE 'helena%' GROUP BY 1;
--     -- esperado: 1 linha "Helena Bracco" = 354 (era 182+159+13 em 3 rótulos)
--   SELECT tipo_venda, count(*) FROM hub GROUP BY 1 ORDER BY 2 DESC;
--     -- esperado: só {Nova, Renovacao, Ascensao} (sem "Nova venda"/"Migração PDA Pro")
--   SELECT count(*) FROM hub WHERE closer_id IS NOT NULL;  -- nº de linhas com chave resolvida
-- ───────────────────────────────────────────────────────────────────────────
