-- ============================================================================
-- 005 — Telemetria: Auditoria + métricas de uso
-- Toda interação no /api/ask é registrada para auditoria, melhoria e KPIs do sistema.
-- ============================================================================

CREATE TABLE IF NOT EXISTS query_telemetry (
  id                  SERIAL PRIMARY KEY,
  user_id             TEXT NOT NULL,                              -- email
  conversation_id     UUID NOT NULL,
  question            TEXT NOT NULL,
  tools_called        JSONB,                                      -- [{name, input, duration_ms}]
  response_text       TEXT,
  total_duration_ms   INT,
  tokens_input        INT,
  tokens_output       INT,
  model               TEXT,                                       -- 'claude-opus-4-7' etc
  thumbs              JSONB,                                      -- {value: 'up'|'down', comment: '...'}
  created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_query_telemetry_user_date ON query_telemetry (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_query_telemetry_conversation ON query_telemetry (conversation_id);
CREATE INDEX IF NOT EXISTS idx_query_telemetry_thumbs ON query_telemetry ((thumbs->>'value'))
  WHERE thumbs IS NOT NULL;

COMMENT ON TABLE query_telemetry IS
  'Auditoria de todas as queries no /api/ask. Critério de aceite PRD: retenção ≥ 12 meses.';

-- Garantia: NÃO armazenar PII além do email do usuário (regra PRD §16)
-- A coluna question pode conter nome de cliente se diretor pedir explicitamente — anonymizar em jobs analíticos.
