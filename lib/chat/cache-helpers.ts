// Helpers de prompt caching multi-turn pro chat.
//
// Opus 4.7 permite até 4 cache_control breakpoints simultâneos. O primeiro
// fica no system prompt (lib/ai/anthropic-provider.ts). O segundo, na
// penúltima mensagem da conversa — isso transforma o prefix de turnos
// anteriores em cache barato (~10% do preço normal).

import type Anthropic from "@anthropic-ai/sdk"
import type { AIMessage } from "@/lib/ai"

/**
 * Adiciona `cache_control: "ephemeral"` no último bloco da penúltima
 * mensagem. Retorna uma cópia — não muta o array de entrada.
 *
 * Comportamento:
 * - `messages.length < 2` → retorna o array original (nada a cachear)
 * - `target.content` é string → converte pra `[{ type: "text", text }]`
 * - `target.content` já é array → preserva todos os blocos, marca o último
 * - Se o array de blocos estiver vazio → retorna o array original (no-op safe)
 */
export function withTrailingCache(messages: AIMessage[]): AIMessage[] {
  if (messages.length < 2) return messages
  const cloned = [...messages]
  const target = cloned[cloned.length - 2]
  const blocks =
    typeof target.content === "string"
      ? [{ type: "text" as const, text: target.content }]
      : ([...(target.content as Anthropic.ContentBlockParam[])])
  if (blocks.length === 0) return messages
  const lastIdx = blocks.length - 1
  blocks[lastIdx] = {
    ...blocks[lastIdx],
    cache_control: { type: "ephemeral" },
  } as Anthropic.ContentBlockParam
  cloned[cloned.length - 2] = { ...target, content: blocks }
  return cloned
}
