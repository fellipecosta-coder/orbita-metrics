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
