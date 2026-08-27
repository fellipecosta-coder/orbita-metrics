-- migration 022 — Nome normalizado para dedup robusto + materialized views de performance
-- ─────────────────────────────────────────────────────────────────────────────
-- Parte A: função de normalização de nome (remove acentos, colapsa espaços,
--          pega primeiro + último nome) → dedup Slack × Sheets sem depender de
--          correspondência exata de string.
-- Parte B: daily_metrics e weekly_metrics — views materializadas que aceleram
--          sparklines e série temporal de ~400ms → ~10ms por query.
-- ─────────────────────────────────────────────────────────────────────────────


-- ═══════════════════════════════════════════════════════════════
-- PARTE A — NOME NORMALIZADO
-- ═══════════════════════════════════════════════════════════════

-- Extensão para remover acentos (já disponível no Supabase/Postgres)
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Função: normaliza nome para dedup
-- Ex: "João Carlos da Silva" → "joao silva"
CREATE OR REPLACE FUNCTION normalize_lead_name(raw TEXT) RETURNS TEXT
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT
    regexp_replace(
      trim(
        -- pega apenas primeiro + último token após remover acentos e lowercase
        regexp_replace(
          lower(unaccent(trim(raw))),
          '\s+', ' ', 'g'          -- colapsa múltiplos espaços
        )
      ),
      '^(\S+).*\s(\S+)$', '\1 \2'  -- "joao carlos silva" → "joao silva"
    )
$$;

-- Índice nas tabelas de venda para acelerar o JOIN de dedup
CREATE INDEX IF NOT EXISTS idx_vendas_norm_nome
  ON vendas (normalize_lead_name(nome_lead));

CREATE INDEX IF NOT EXISTS idx_vendas_recentes_norm_nome
  ON vendas_recentes (normalize_lead_name(nome_lead));

CREATE INDEX IF NOT EXISTS idx_agendamentos_norm_nome
  ON agendamentos (normalize_lead_name(nome_lead));


-- ═══════════════════════════════════════════════════════════════
-- PARTE B — MATERIALIZED VIEWS DE PERFORMANCE
-- ═══════════════════════════════════════════════════════════════

-- ──────────────────────────────────────────────────────────────
-- daily_metrics: agregado diário de todas as métricas do hub.
-- Fonte: view hub (UNION das 3 tabelas de vendas).
-- Atualização: REFRESH CONCURRENTLY no sync diário (05h BRT).
-- ──────────────────────────────────────────────────────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS daily_metrics AS
SELECT
  data_referencia_fechamento_date                              AS dia,

  -- Totais
  COALESCE(SUM(valor), 0)                                      AS receita_total,
  COALESCE(SUM(receita), 0)                                    AS cash_collected,
  COUNT(*)                                                      AS qtd_total,

  -- Por tipo de venda
  COALESCE(SUM(valor)   FILTER (WHERE tipo_venda IN ('Nova','Nova venda')), 0)   AS receita_novas,
  COALESCE(COUNT(*)     FILTER (WHERE tipo_venda IN ('Nova','Nova venda')), 0)   AS qtd_novas,
  COALESCE(SUM(valor)   FILTER (WHERE tipo_venda = 'Renovacao'), 0)              AS receita_renovacoes,
  COALESCE(COUNT(*)     FILTER (WHERE tipo_venda = 'Renovacao'), 0)              AS qtd_renovacoes,
  COALESCE(SUM(valor)   FILTER (WHERE tipo_venda IN ('Ascensao','Migração PDA Pro')), 0) AS receita_ascensoes,
  COALESCE(COUNT(*)     FILTER (WHERE tipo_venda IN ('Ascensao','Migração PDA Pro')), 0) AS qtd_ascensoes,

  -- Recorrência (Renovação + Ascensão)
  COALESCE(SUM(valor) FILTER (
    WHERE tipo_venda IN ('Renovacao','Ascensao','Migração PDA Pro')
  ), 0)                                                         AS receita_recorrente,

  -- Ticket médio (vendas novas)
  CASE
    WHEN COUNT(*) FILTER (WHERE tipo_venda IN ('Nova','Nova venda')) > 0
    THEN SUM(valor) FILTER (WHERE tipo_venda IN ('Nova','Nova venda'))
         / COUNT(*) FILTER (WHERE tipo_venda IN ('Nova','Nova venda'))
    ELSE 0
  END                                                           AS ticket_medio_novas

FROM hub
WHERE
  data_referencia_fechamento_date IS NOT NULL
  AND data_referencia_fechamento_date >= CURRENT_DATE - INTERVAL '2 years'
GROUP BY 1
ORDER BY 1;

-- Índice único para REFRESH CONCURRENTLY
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_metrics_dia
  ON daily_metrics (dia);

-- Índice para range queries (últimos 30/90 dias)
CREATE INDEX IF NOT EXISTS idx_daily_metrics_dia_range
  ON daily_metrics (dia DESC);


-- ──────────────────────────────────────────────────────────────
-- weekly_metrics: agrega daily_metrics em semanas ISO (Seg–Dom).
-- Calculado a partir de daily_metrics para manter consistência.
-- ──────────────────────────────────────────────────────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS weekly_metrics AS
SELECT
  date_trunc('week', dia)::date                                AS semana_inicio,
  (date_trunc('week', dia) + INTERVAL '6 days')::date          AS semana_fim,
  to_char(date_trunc('week', dia), 'IYYY-IW')                  AS semana_iso,

  SUM(receita_total)      AS receita_total,
  SUM(cash_collected)     AS cash_collected,
  SUM(qtd_total)          AS qtd_total,
  SUM(receita_novas)      AS receita_novas,
  SUM(qtd_novas)          AS qtd_novas,
  SUM(receita_renovacoes) AS receita_renovacoes,
  SUM(qtd_renovacoes)     AS qtd_renovacoes,
  SUM(receita_ascensoes)  AS receita_ascensoes,
  SUM(qtd_ascensoes)      AS qtd_ascensoes,
  SUM(receita_recorrente) AS receita_recorrente,
  CASE WHEN SUM(qtd_novas) > 0
    THEN SUM(receita_novas) / SUM(qtd_novas)
    ELSE 0
  END                     AS ticket_medio_novas

FROM daily_metrics
GROUP BY 1, 2, 3
ORDER BY 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_metrics_semana
  ON weekly_metrics (semana_inicio);


-- ──────────────────────────────────────────────────────────────
-- monthly_metrics: agrega por mês (para série histórica).
-- ──────────────────────────────────────────────────────────────
CREATE MATERIALIZED VIEW IF NOT EXISTS monthly_metrics AS
SELECT
  date_trunc('month', dia)::date                               AS mes,
  to_char(date_trunc('month', dia), 'YYYY-MM')                 AS mes_iso,

  SUM(receita_total)      AS receita_total,
  SUM(cash_collected)     AS cash_collected,
  SUM(qtd_total)          AS qtd_total,
  SUM(receita_novas)      AS receita_novas,
  SUM(qtd_novas)          AS qtd_novas,
  SUM(receita_renovacoes) AS receita_renovacoes,
  SUM(qtd_renovacoes)     AS qtd_renovacoes,
  SUM(receita_ascensoes)  AS receita_ascensoes,
  SUM(qtd_ascensoes)      AS qtd_ascensoes,
  SUM(receita_recorrente) AS receita_recorrente,
  CASE WHEN SUM(qtd_novas) > 0
    THEN SUM(receita_novas) / SUM(qtd_novas)
    ELSE 0
  END                     AS ticket_medio_novas

FROM daily_metrics
GROUP BY 1, 2
ORDER BY 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_metrics_mes
  ON monthly_metrics (mes);


-- ═══════════════════════════════════════════════════════════════
-- FUNÇÃO DE REFRESH (chamada pelo sync diário após upserts)
-- ═══════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION refresh_metrics_views()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY daily_metrics;
  REFRESH MATERIALIZED VIEW CONCURRENTLY weekly_metrics;
  REFRESH MATERIALIZED VIEW CONCURRENTLY monthly_metrics;
END;
$$;

COMMENT ON MATERIALIZED VIEW daily_metrics  IS 'Métricas diárias do hub — atualizar com refresh_metrics_views()';
COMMENT ON MATERIALIZED VIEW weekly_metrics IS 'Métricas semanais (ISO Seg–Dom) — derivado de daily_metrics';
COMMENT ON MATERIALIZED VIEW monthly_metrics IS 'Métricas mensais — derivado de daily_metrics';
COMMENT ON FUNCTION normalize_lead_name IS 'Remove acentos, lowercase, pega primeiro+último token — para dedup de nomes';
