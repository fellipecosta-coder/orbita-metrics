-- ============================================================================
-- 016 — Memory store v0: fatos persistidos por usuário
--
-- Ideia: o diretor diz coisas tipo "considere que excluímos teste 7 dias",
-- "minha meta de receita é 1.2M/mês", "lembra que a Lívia tá em férias".
-- Sem memória, ele teria que repetir em toda conversa. Com memória, o
-- system_prompt anexa esses fatos automaticamente.
--
-- v0 NÃO usa embeddings — lista textual simples. Adequado pra dezenas/centenas
-- de fatos por usuário, com filtro por relevance_score básico (recência + boost manual).
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_facts (
  id              SERIAL PRIMARY KEY,
  user_email      TEXT NOT NULL,
  fact            TEXT NOT NULL,
  category        TEXT,                              -- 'preferencia' | 'contexto_operacional' | 'meta' | 'pessoa' | 'outro'
  source          TEXT NOT NULL DEFAULT 'manual',    -- 'manual' | 'auto' (futuro: extração automática de conversa)
  pinned          BOOLEAN NOT NULL DEFAULT FALSE,    -- se true, sempre vai pro system prompt
  archived        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_facts_user_active
  ON user_facts (user_email, updated_at DESC)
  WHERE archived = FALSE;

CREATE INDEX IF NOT EXISTS idx_user_facts_pinned
  ON user_facts (user_email)
  WHERE pinned = TRUE AND archived = FALSE;

COMMENT ON TABLE user_facts IS
  'Memory store v0 — fatos textuais por usuário, anexados ao system prompt do /api/chat.';
COMMENT ON COLUMN user_facts.category IS
  'preferencia (estilo de resposta), contexto_operacional (regras do negócio), meta (números-alvo), pessoa (info sobre time), outro.';
COMMENT ON COLUMN user_facts.pinned IS
  'Fatos pinned vão SEMPRE pro system prompt. Outros entram via top-N por recência (limite no app).';
