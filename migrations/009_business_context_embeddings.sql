-- RAG híbrido: adiciona embeddings semânticos ao business_context_docs (ADITIVO).
-- O FTS (content_tsv) permanece intacto como fallback → zero regressão.
-- Embeddings: Gemini gemini-embedding-001 (3072 dims). Sem índice ANN — ~140 docs
-- fazem seq-scan cosine instantâneo; se o corpus crescer muito, truncar p/ <=2000
-- dims + HNSW. Idempotente.
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE business_context_docs
  ADD COLUMN IF NOT EXISTS embedding vector(3072),
  ADD COLUMN IF NOT EXISTS embedding_model text,
  ADD COLUMN IF NOT EXISTS embedding_hash text;  -- content_hash p/ qual o embedding foi gerado (detecta staleness)

-- Busca semântica (KNN cosine). query_embedding chega como texto '[...]' (evita
-- coerção de vector via PostgREST) e é castado p/ vector. Retorna similaridade 0..1.
CREATE OR REPLACE FUNCTION match_business_context(
  query_embedding text,
  match_count int DEFAULT 8
)
RETURNS TABLE (
  path text, title text, type text, domain text, content text,
  related_metrics text[], tags text[], meeting_type text, meeting_date date,
  participants text[], related_people text[], fonte text,
  similarity float
)
LANGUAGE sql STABLE AS $$
  SELECT d.path, d.title, d.type, d.domain, d.content,
         d.related_metrics, d.tags, d.meeting_type, d.meeting_date,
         d.participants, d.related_people, d.fonte,
         1 - (d.embedding <=> query_embedding::vector) AS similarity
  FROM business_context_docs d
  WHERE d.embedding IS NOT NULL
  ORDER BY d.embedding <=> query_embedding::vector
  LIMIT match_count;
$$;
