-- ============================================================================
-- 003 — Camada 4 PRD: Forecasts pré-computados (Prophet)
-- Job compute_forecasts.py roda diariamente às 02:00 e popula esta tabela.
-- ============================================================================

CREATE TABLE IF NOT EXISTS forecasts (
  id                SERIAL PRIMARY KEY,
  metric            TEXT NOT NULL,                                -- ex: 'receita_total'
  forecast_for_date DATE NOT NULL,                                -- a data sendo prevista
  horizon_days      INT NOT NULL CHECK (horizon_days IN (7, 30, 90)),
  point_estimate    NUMERIC NOT NULL,
  lower_bound       NUMERIC,                                      -- intervalo de confiança 80%
  upper_bound       NUMERIC,
  model             TEXT NOT NULL CHECK (model IN (
                      'prophet', 'naive_seasonal', 'manual'
                    )),
  drivers           JSONB,                                        -- features/parametros do modelo
  vs_goal_pct       NUMERIC,                                      -- gap projetado contra meta
  computed_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (metric, forecast_for_date, horizon_days, model)
);

CREATE INDEX IF NOT EXISTS idx_forecasts_lookup ON forecasts (metric, forecast_for_date);

COMMENT ON TABLE forecasts IS
  'Forecasts pré-computados via Prophet. Métricas com forecast_enabled=true em /contexto/metricas/*.yaml são processadas.';

COMMENT ON COLUMN forecasts.drivers IS
  'Features ou parâmetros do modelo. Ex: {"seasonality_mode": "additive", "weekly_seasonality": true, "holidays": ["2026-05-01"]}';
