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
