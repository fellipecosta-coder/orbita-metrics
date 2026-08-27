// Re-exports do provider de AI.
//
// Uso típico:
//   import { getAIProvider } from "@/lib/ai"
//   const result = await getAIProvider().complete({ system, messages, tools })

export type {
  AIProvider,
  AICompletionParams,
  AICompletionResult,
  AIMessage,
  AIUsage,
  Role,
} from "./provider"

export { withRetry } from "./retry"
export { AnthropicProvider, getAnthropicProvider } from "./anthropic-provider"

// Factory atual: Anthropic. Pra trocar de provider no futuro,
// alterar APENAS aqui.
import { getAnthropicProvider } from "./anthropic-provider"

export function getAIProvider() {
  return getAnthropicProvider()
}
