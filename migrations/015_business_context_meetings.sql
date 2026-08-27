-- ============================================================================
-- 015 — Estende business_context_docs para suportar reuniões e onboardings
-- Indexação dos markdowns gerados por scripts/docx_to_rag.py em
-- /contexto/business/reunioes/ e /contexto/business/onboarding/
-- ============================================================================

-- 1. Aceitar novos types
ALTER TABLE business_context_docs DROP CONSTRAINT IF EXISTS business_context_docs_type_check;
ALTER TABLE business_context_docs
  ADD CONSTRAINT business_context_docs_type_check CHECK (type IN (
    'glossario', 'okr', 'playbook', 'dominio', 'decisao', 'pessoas',
    'reuniao', 'onboarding'
  ));

-- 2. Colunas específicas de reuniões (NULL pros types existentes)
ALTER TABLE business_context_docs ADD COLUMN IF NOT EXISTS meeting_type    TEXT;
ALTER TABLE business_context_docs ADD COLUMN IF NOT EXISTS meeting_date    DATE;
ALTER TABLE business_context_docs ADD COLUMN IF NOT EXISTS participants    TEXT[];
ALTER TABLE business_context_docs ADD COLUMN IF NOT EXISTS related_people  TEXT[];
ALTER TABLE business_context_docs ADD COLUMN IF NOT EXISTS fonte           TEXT;

-- 3. Índices úteis pra filtrar busca por tipo de reunião e data
CREATE INDEX IF NOT EXISTS idx_business_context_meeting_type ON business_context_docs (meeting_type);
CREATE INDEX IF NOT EXISTS idx_business_context_meeting_date ON business_context_docs (meeting_date);
CREATE INDEX IF NOT EXISTS idx_business_context_participants ON business_context_docs USING GIN (participants);
CREATE INDEX IF NOT EXISTS idx_business_context_people      ON business_context_docs USING GIN (related_people);

COMMENT ON COLUMN business_context_docs.meeting_type IS
  'Subtipo de reunião quando type=reuniao: daily_blitz_sdrs, abertura_sprint, comite_comercial, etc. Para type=onboarding: onboarding_sdr ou onboarding_closer.';
COMMENT ON COLUMN business_context_docs.meeting_date IS
  'Data da reunião (extraída do nome do arquivo .docx original).';
COMMENT ON COLUMN business_context_docs.participants IS
  'Pessoas presentes na reunião (identificadas pelo modelo no JSON).';
COMMENT ON COLUMN business_context_docs.related_people IS
  'União de participantes + pessoas citadas nos chunks; usado pra filtrar busca por pessoa.';
