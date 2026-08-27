-- 024_vozes_sintese.sql
-- Cache da síntese do /api/produto/vozes (Claude Opus). A rota chamava o modelo
-- A CADA carregamento da aba (~53s medidos em prod, perto do timeout da Vercel,
-- ~4k tokens out). Agora a síntese é persistida e servida instantaneamente;
-- só recalcula quando chega feedback novo (a contagem de comentários muda) ou
-- após 7 dias (safety). Idempotente.
--
-- A rota grava/lê best-effort (try/catch): se esta migration não tiver sido
-- aplicada, o endpoint degrada pro comportamento antigo (computa toda vez).

CREATE TABLE IF NOT EXISTS vozes_sintese (
  periodo_key       text PRIMARY KEY,          -- "{start}:{end}" da janela (resolvePeriod)
  comentarios_count int  NOT NULL,             -- chave de invalidação: muda → recalcula
  sintese           jsonb NOT NULL,            -- { topicos: [...], resumo_executivo: "..." }
  model             text,
  computed_at       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE vozes_sintese IS
  'Cache da síntese IA de /api/produto/vozes. Invalida por comentarios_count (feedback novo) ou idade > 7d.';
