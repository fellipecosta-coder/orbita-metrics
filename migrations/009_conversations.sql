-- ============================================================================
-- 009 — Histórico de conversas + mensagens
--
-- Permite que o usuário retome conversas anteriores e veja histórico
-- (PRD §10 + ask: "registro histórico de conversas no chat").
--
-- conversations.title é gerado automaticamente pelo Claude com base na 1ª pergunta
-- (job auxiliar haiku-4-5) ou usa primeiros 60 chars da pergunta.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS conversations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- FK lógico — sem RESTRICT pra não bloquear quando email não está populado
  user_email      TEXT NOT NULL,
  title           TEXT NOT NULL DEFAULT 'Nova conversa',
  archived        BOOLEAN DEFAULT FALSE,
  message_count   INTEGER DEFAULT 0,
  total_tokens_in INTEGER DEFAULT 0,
  total_tokens_out INTEGER DEFAULT 0,
  criada_em       TIMESTAMPTZ DEFAULT NOW(),
  atualizada_em   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_user_date
  ON conversations (user_email, atualizada_em DESC) WHERE NOT archived;

CREATE TABLE IF NOT EXISTS conversation_messages (
  id              SERIAL PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'error')),
  content         TEXT NOT NULL,
  tool_calls      JSONB,                                         -- [{name, input, output, duration_ms}]
  usage           JSONB,                                         -- {input_tokens, output_tokens, cache_read_tokens}
  thumbs          JSONB,                                         -- {value: 'up'|'down', comment}
  model           TEXT,
  criado_em       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conv_messages_conv_date
  ON conversation_messages (conversation_id, criado_em);

-- ============================================================================
-- Trigger: atualiza counts em conversations quando message é inserida
-- ============================================================================

CREATE OR REPLACE FUNCTION _bump_conversation_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE conversations
  SET
    message_count = message_count + 1,
    total_tokens_in =
      COALESCE(total_tokens_in, 0)
      + COALESCE((NEW.usage->>'input_tokens')::int, 0),
    total_tokens_out =
      COALESCE(total_tokens_out, 0)
      + COALESCE((NEW.usage->>'output_tokens')::int, 0),
    atualizada_em = NOW()
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bump_conversation_stats ON conversation_messages;
CREATE TRIGGER trg_bump_conversation_stats
  AFTER INSERT ON conversation_messages
  FOR EACH ROW EXECUTE FUNCTION _bump_conversation_stats();

COMMENT ON TABLE conversations IS
  'Sessões de chat. Cada user tem suas próprias. Title gerado automaticamente da primeira pergunta.';
COMMENT ON TABLE conversation_messages IS
  'Mensagens em ordem. tool_calls expandido pra cards no UI. usage agregado em conversations via trigger.';
