-- ============================================================================
-- 007 — Tabela de metas mensais/trimestrais por métrica (PRD §5.6)
--
-- Usada pelo metrics_engine quando o YAML tem `goal` definido:
--   - meta_atingida_pct compara realizado vs metas.valor
--   - get_forecast usa pra calcular vs_goal_pct
-- ============================================================================

CREATE TABLE IF NOT EXISTS metas (
  id          SERIAL PRIMARY KEY,
  metric      TEXT NOT NULL,                         -- ex: 'receita_total'
  periodo     TEXT NOT NULL                          -- 'mensal' | 'trimestral' | 'anual'
              CHECK (periodo IN ('mensal', 'trimestral', 'anual')),
  ano         INTEGER NOT NULL,
  mes         INTEGER CHECK (mes >= 1 AND mes <= 12),   -- NULL se periodo='trimestral'/'anual'
  trimestre   INTEGER CHECK (trimestre >= 1 AND trimestre <= 4),
  valor       NUMERIC NOT NULL,                      -- valor-alvo na unidade da métrica
  criado_em   TIMESTAMPTZ DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ DEFAULT NOW(),
  observacao  TEXT,
  UNIQUE (metric, periodo, ano, mes, trimestre)
);

CREATE INDEX IF NOT EXISTS idx_metas_lookup ON metas (metric, periodo, ano);

COMMENT ON TABLE metas IS
  'Metas-alvo por métrica e período. Populado pela diretoria via planilha/admin. metrics_engine lê pra calcular vs_goal_pct.';

-- Seed inicial — meta de receita_total Q2 2026 (placeholder do OKR R$ 18M)
INSERT INTO metas (metric, periodo, ano, trimestre, valor, observacao)
VALUES
  ('receita_total', 'trimestral', 2026, 2, 14000000, 'OKR Q2 KR1 - placeholder, validar com diretoria'),
  ('receita_vendas_novas', 'trimestral', 2026, 2, 8400000, 'Composição: ~60% da receita total'),
  ('receita_renovacoes', 'trimestral', 2026, 2, 3500000, 'Composição: ~25%'),
  ('receita_ascensoes', 'trimestral', 2026, 2, 2100000, 'Composição: ~15%')
ON CONFLICT (metric, periodo, ano, mes, trimestre) DO NOTHING;
