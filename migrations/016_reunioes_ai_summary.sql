-- ============================================================================
-- 016 — Tabelas de reuniões TL;DV + coluna ai_summary
-- Cria reunioes + reunioes_pontos se não existirem, depois adiciona ai_summary.
-- ============================================================================

-- Tabela principal — uma linha por call gravada
CREATE TABLE IF NOT EXISTS reunioes (
  id                TEXT PRIMARY KEY,
  nome              TEXT NOT NULL DEFAULT 'Reunião sem título',
  data_reuniao      TIMESTAMPTZ,
  duracao_seg       INTEGER,
  closer_sdr        TEXT,
  closer_sdr_id     TEXT,
  cliente_nome      TEXT,
  cliente_email     TEXT,
  organizador_email TEXT,
  url_tldv          TEXT,
  template          TEXT,
  total_pontos      INTEGER NOT NULL DEFAULT 0,
  transcript        JSONB,
  raw_payload       JSONB,
  ai_summary        JSONB,
  criado_em         TIMESTAMPTZ DEFAULT NOW(),
  atualizado_em     TIMESTAMPTZ DEFAULT NOW()
);

-- Highlights categorizados por topic TL;DV
CREATE TABLE IF NOT EXISTS reunioes_pontos (
  id            TEXT PRIMARY KEY,
  reuniao_id    TEXT NOT NULL REFERENCES reunioes(id) ON DELETE CASCADE,
  categoria     TEXT NOT NULL CHECK (categoria IN ('perfil','dores','financeiro','resultado','action','outros')),
  topico        TEXT,
  topico_resumo TEXT,
  texto         TEXT NOT NULL,
  timestamp_seg INTEGER,
  criado_em     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reunioes_data        ON reunioes (data_reuniao DESC);
CREATE INDEX IF NOT EXISTS idx_reunioes_closer      ON reunioes (closer_sdr);
CREATE INDEX IF NOT EXISTS idx_reunioes_pontos_rid  ON reunioes_pontos (reuniao_id);

-- Trigger: mantém total_pontos sincronizado
CREATE OR REPLACE FUNCTION _sync_total_pontos() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE reunioes
     SET total_pontos = (SELECT COUNT(*) FROM reunioes_pontos WHERE reuniao_id = COALESCE(NEW.reuniao_id, OLD.reuniao_id)),
         atualizado_em = NOW()
   WHERE id = COALESCE(NEW.reuniao_id, OLD.reuniao_id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_total_pontos ON reunioes_pontos;
CREATE TRIGGER trg_sync_total_pontos
  AFTER INSERT OR UPDATE OR DELETE ON reunioes_pontos
  FOR EACH ROW EXECUTE FUNCTION _sync_total_pontos();

-- Garante a coluna ai_summary caso a tabela já exista sem ela
ALTER TABLE reunioes ADD COLUMN IF NOT EXISTS ai_summary JSONB;

COMMENT ON TABLE reunioes IS 'Calls gravadas via TL;DV. Populado pelo webhook /api/tldv_webhook.py.';
COMMENT ON TABLE reunioes_pontos IS 'Highlights TL;DV classificados por categoria de negócio.';
COMMENT ON COLUMN reunioes.ai_summary IS
$$Resumo gerado por Claude Haiku (POST /api/reunioes/:id/summarize). Schema:
{
  "sinal": "Fechou|Quente|Morno|Frio|No-show|Pendente",
  "insight": "2-3 frases sobre o que aconteceu",
  "compromisso": "próximo passo ou null",
  "objecao_principal": "objeção principal ou null",
  "gerado_em": "ISO timestamp"
}$$;
