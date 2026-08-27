-- migration 021 — Tabela deals: pipeline aberto do Zoho CRM
-- Substitui o stub em /api/zoho_pipeline com dados reais.
-- Populada por scripts/jobs/sync_zoho_deals.py (cron 30 min).

CREATE TABLE IF NOT EXISTS deals (
  -- Identificação
  zoho_id            TEXT PRIMARY KEY,          -- ID do deal no Zoho CRM
  nome_lead          TEXT NOT NULL,
  email_lead         TEXT,
  telefone_lead      TEXT,

  -- Responsáveis
  closer             TEXT,                       -- nome do vendedor (owner)
  sdr                TEXT,                       -- SDR que gerou o lead

  -- Pipeline
  stage              TEXT NOT NULL,             -- stage atual no Zoho
  stage_anterior     TEXT,                      -- stage anterior (detecta progressão)
  probabilidade      INTEGER DEFAULT 0,         -- % estimado de fechamento (0-100)

  -- Financeiro
  valor_potencial    NUMERIC(12,2),             -- montante estimado do deal
  produto            TEXT,                       -- produto de interesse

  -- Datas
  data_entrada       DATE,                       -- quando o lead entrou no funil
  data_ultima_atividade DATE,                   -- última ação registrada
  data_fechamento_prevista DATE,                -- close date estimada pelo closer
  data_fechamento_real DATE,                    -- preenchida quando ganho/perdido

  -- Status computados
  is_ganho           BOOLEAN GENERATED ALWAYS AS (stage = 'Ganho') STORED,
  is_perdido         BOOLEAN GENERATED ALWAYS AS (stage IN ('Perdido', 'Descartado')) STORED,
  is_aberto          BOOLEAN GENERATED ALWAYS AS (stage NOT IN ('Ganho', 'Perdido', 'Descartado')) STORED,
  dias_em_aberto     INTEGER,                   -- calculado no sync

  -- Tracking de sync
  synced_at          TIMESTAMPTZ DEFAULT NOW(),
  source             TEXT DEFAULT 'zoho-crm'
);

-- Índices para queries comuns
CREATE INDEX IF NOT EXISTS idx_deals_stage       ON deals (stage);
CREATE INDEX IF NOT EXISTS idx_deals_closer      ON deals (closer);
CREATE INDEX IF NOT EXISTS idx_deals_is_aberto   ON deals (is_aberto) WHERE is_aberto;
CREATE INDEX IF NOT EXISTS idx_deals_synced_at   ON deals (synced_at);

-- RLS — só autenticados leem
ALTER TABLE deals ENABLE ROW LEVEL SECURITY;
CREATE POLICY IF NOT EXISTS deals_auth_read
  ON deals FOR SELECT
  TO authenticated
  USING (true);

-- View: pipeline aberto consolidado (substitui o stub zoho_pipeline)
CREATE OR REPLACE VIEW pipeline_aberto AS
SELECT
  zoho_id,
  nome_lead,
  closer,
  sdr,
  stage,
  probabilidade,
  valor_potencial,
  produto,
  data_entrada,
  data_ultima_atividade,
  data_fechamento_prevista,
  dias_em_aberto,
  -- Valor ponderado pela probabilidade
  ROUND(valor_potencial * probabilidade / 100.0, 2) AS valor_ponderado,
  synced_at
FROM deals
WHERE is_aberto = TRUE
ORDER BY valor_potencial DESC NULLS LAST;

COMMENT ON TABLE deals IS 'Pipeline Zoho CRM — atualizado a cada 30min por sync_zoho_deals.py';
COMMENT ON VIEW pipeline_aberto IS 'Deals abertos com valor ponderado por probabilidade';
