-- ============================================================================
-- 004 — Camada 5 PRD: Briefings diários
-- JSON pré-computado às 06:00 BRT que serve como contexto inicial em toda conversa.
-- Responde 80% das perguntas de huddle sem precisar de tool call.
-- ============================================================================

CREATE TABLE IF NOT EXISTS daily_briefings (
  data                    DATE PRIMARY KEY,
  payload                 JSONB NOT NULL,
  generated_at            TIMESTAMPTZ DEFAULT NOW(),
  generation_duration_ms  INT,
  status                  TEXT DEFAULT 'ok'
                          CHECK (status IN ('ok', 'partial', 'failed'))
);

COMMENT ON TABLE daily_briefings IS
  'Briefing diário pré-computado. Schema do payload em /docs/briefing_schema.json (ver PRD §9.3).';

COMMENT ON COLUMN daily_briefings.payload IS
  $$Estrutura esperada:
{
  "data": "2026-05-10",
  "north_star": { metric, valor_mtd, meta_mtd, vs_meta_pct, delta_7d_pct, delta_30d_pct, status },
  "metricas_diarias": { <nome>: { valor_ontem, baseline_30d, delta_pct, status } },
  "anomalias": [ { metrica, severidade, valor, baseline_30d, z_score, primeira_deteccao, duracao_dias, playbook_sugerido } ],
  "vitorias_24h": [ { tipo, descricao, valor } ],
  "pontos_atencao": [ { descricao, metricas, investigar } ],
  "eventos_recentes_7d": [ ... ],
  "eventos_proximos_7d": [ ... ],
  "forecasts_resumo": { <metric>_<horizon>: { point, vs_meta_pct } },
  "okrs_status": [ { kr, atual, meta, progresso_pct, dias_restantes, status } ]
}
$$;
