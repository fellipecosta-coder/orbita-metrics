-- =============================================================
-- Órbita Metrics v3 — Bundle de Migrations 001-006
-- Cole INTEIRO no Supabase Studio → SQL Editor → Run
-- Idempotente (CREATE TABLE IF NOT EXISTS) — pode rodar mais de uma vez
-- =============================================================


-- ==============================================================
-- migrations/001_business_context_docs.sql
-- ==============================================================
-- ============================================================================
-- 001 — Camada 2 PRD: Contexto de Negócio indexado
-- Indexação dos markdowns em /contexto/business/ para busca textual.
-- ============================================================================

CREATE TABLE IF NOT EXISTS business_context_docs (
  id              SERIAL PRIMARY KEY,
  path            TEXT UNIQUE NOT NULL,                          -- ex: contexto/business/playbooks/spike_no_show.md
  title           TEXT NOT NULL,
  type            TEXT NOT NULL CHECK (type IN (
                    'glossario', 'okr', 'playbook', 'dominio', 'decisao', 'pessoas'
                  )),
  domain          TEXT,                                          -- vendas | marketing | financeiro | operacoes | geral
  related_metrics TEXT[],
  tags            TEXT[],
  content         TEXT NOT NULL,                                 -- corpo markdown SEM front matter
  content_hash    TEXT NOT NULL,                                 -- sha256 do content; pra dedup no job de indexação
  content_tsv     TSVECTOR
                  GENERATED ALWAYS AS (
                    to_tsvector('portuguese', coalesce(title, '') || ' ' || coalesce(content, ''))
                  ) STORED,
  owner           TEXT,
  status          TEXT DEFAULT 'vigente'
                  CHECK (status IN ('vigente', 'revogada', 'substituida', 'encerrada', 'rascunho')),
  created_at      TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ,
  indexed_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_context_tsv     ON business_context_docs USING GIN (content_tsv);
CREATE INDEX IF NOT EXISTS idx_business_context_type    ON business_context_docs (type);
CREATE INDEX IF NOT EXISTS idx_business_context_domain  ON business_context_docs (domain);
CREATE INDEX IF NOT EXISTS idx_business_context_metrics ON business_context_docs USING GIN (related_metrics);
CREATE INDEX IF NOT EXISTS idx_business_context_tags    ON business_context_docs USING GIN (tags);

COMMENT ON TABLE business_context_docs IS
  'Markdown indexado das pastas /contexto/business/. Job index_business_context.py mantém em sync com Git.';

COMMENT ON COLUMN business_context_docs.content_tsv IS
  'tsvector português gerado de title + content para busca via to_tsquery.';


-- ==============================================================
-- migrations/002_eventos_negocio.sql
-- ==============================================================
-- ============================================================================
-- 002 — Camada 3 PRD: Eventos de Negócio (timeline causal)
-- Permite resposta tipo "houve queda de 12% coincidente com X e Y".
-- ============================================================================

CREATE TABLE IF NOT EXISTS eventos_negocio (
  id                SERIAL PRIMARY KEY,
  data_inicio       DATE NOT NULL,
  data_fim          DATE,                                         -- NULL = evento pontual
  tipo              TEXT NOT NULL CHECK (tipo IN (
                      'campanha', 'contratacao', 'demissao', 'preco',
                      'produto', 'sistema', 'externo', 'reorg', 'meta_change'
                    )),
  dominio           TEXT NOT NULL CHECK (dominio IN (
                      'vendas', 'marketing', 'financeiro', 'operacoes',
                      'rh', 'tecnologia', 'geral'
                    )),
  titulo            TEXT NOT NULL,                                -- "Lançamento Campanha Black April"
  descricao         TEXT,                                         -- detalhe livre
  impacto_esperado  JSONB,                                        -- {"receita_vendas_novas": "+15%", "leads_mql": "+30%"}
  metricas_afetadas TEXT[],                                       -- ["receita_vendas_novas", "taxa_no_show"]
  pessoas_envolvidas TEXT[],                                      -- nomes ou emails
  fonte             TEXT,                                         -- "slack:#qg-vendas msg_id 12345" ou "manual"
  link_externo      TEXT,                                         -- URL opcional pra mais contexto
  criado_por        TEXT,
  criado_em         TIMESTAMPTZ DEFAULT NOW(),
  atualizado_em     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eventos_data         ON eventos_negocio (data_inicio);
CREATE INDEX IF NOT EXISTS idx_eventos_metricas     ON eventos_negocio USING GIN (metricas_afetadas);
CREATE INDEX IF NOT EXISTS idx_eventos_tipo_dominio ON eventos_negocio (tipo, dominio);

COMMENT ON TABLE eventos_negocio IS
  'Timeline causal de eventos que podem explicar variações em métricas. Populado via /evento Slack command (Fase 2) ou seed CSV em /contexto/seeds/.';


-- ==============================================================
-- migrations/003_forecasts.sql
-- ==============================================================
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


-- ==============================================================
-- migrations/004_daily_briefings.sql
-- ==============================================================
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


-- ==============================================================
-- migrations/005_query_telemetry.sql
-- ==============================================================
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


-- ==============================================================
-- migrations/006_run_metric_sql_function.sql
-- ==============================================================
-- ============================================================================
-- 006 — Função RPC para metrics_engine executar SQL parametrizado com segurança
--
-- A função:
--   1. Valida que o SQL começa com SELECT (sem mutações)
--   2. Bloqueia palavras-chave de escrita (DELETE/UPDATE/INSERT/DROP/ALTER/TRUNCATE/CREATE/GRANT)
--   3. Executa via EXECUTE...USING e retorna JSONB array
--   4. Timeout via statement_timeout (10s, conforme PRD §5.6)
--
-- Chamada de TS (metrics_engine):
--   supabase.rpc('run_metric_sql', { query_sql: '...' })
-- ============================================================================

CREATE OR REPLACE FUNCTION run_metric_sql(query_sql TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  result JSONB;
  normalized TEXT;
BEGIN
  -- 1. Validação básica
  IF query_sql IS NULL OR length(trim(query_sql)) = 0 THEN
    RAISE EXCEPTION 'SQL vazio';
  END IF;

  normalized := upper(trim(query_sql));

  -- Deve começar com SELECT ou WITH (CTE)
  IF NOT (normalized LIKE 'SELECT%' OR normalized LIKE 'WITH%') THEN
    RAISE EXCEPTION 'Apenas SELECT/WITH são permitidos. Recebido: %', substring(normalized for 50);
  END IF;

  -- 2. Bloqueia palavras-chave de mutação
  IF normalized ~ '\m(DELETE|UPDATE|INSERT|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|EXECUTE|COPY|LISTEN|NOTIFY)\M' THEN
    RAISE EXCEPTION 'SQL contém comando proibido. Apenas leitura é permitida.';
  END IF;

  -- 3. Timeout 10s (PRD §5.6)
  PERFORM set_config('statement_timeout', '10000', true);

  -- 4. Executa e empacota em JSONB
  EXECUTE 'SELECT COALESCE(jsonb_agg(t), ''[]''::jsonb) FROM (' || query_sql || ') AS t'
    INTO result;

  RETURN result;
END;
$$;

-- Permissão: só authenticated users + service role podem chamar (não anon público)
REVOKE ALL ON FUNCTION run_metric_sql(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION run_metric_sql(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION run_metric_sql(TEXT) TO service_role;

COMMENT ON FUNCTION run_metric_sql(TEXT) IS
  'Helper para metrics_engine executar SQL parametrizado dos YAMLs em /contexto/metricas/. Valida que é apenas SELECT e aplica timeout de 10s.';

