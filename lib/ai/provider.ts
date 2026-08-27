// Abstração de provider de LLM. Permite trocar Anthropic ↔ outro provider
// (OpenAI, Gemini, etc.) sem mexer no código que consome.
//
// IMPORTANTE: nosso uso de tool_use (Anthropic-specific) está no campo
// `tools` + `toolChoice`. Se algum dia trocarmos pra outro provider, a
// implementação concreta traduz pro formato dele.

import type Anthropic from "@anthropic-ai/sdk"

export type Role = "user" | "assistant"

export interface AIMessage {
  role: Role
  // String simples OU array de blocos (pra tool_use/tool_result).
  // Usar `Anthropic.MessageParam["content"]` quando incluir tool_result.
  content: string | Anthropic.MessageParam["content"]
}

export interface AICompletionParams {
  system: string
  messages: AIMessage[]
  model?: string
  maxTokens?: number
  tools?: Anthropic.Tool[]
  toolChoice?: Anthropic.ToolChoice
  // Opus 4.7 only accepts adaptive thinking. `display: "summarized"` opt-in
  // is required for thinking text to be returned to the client.
  thinking?: { type: "adaptive"; display?: "summarized" | "omitted" } | { type: "disabled" }
  // Effort knob (Opus 4.5+, Sonnet 4.6): controls thinking depth + token spend.
  // `xhigh` is the recommended default for agentic/coding on Opus 4.7.
  effort?: "low" | "medium" | "high" | "xhigh" | "max"
}

export interface AIUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheCreationTokens?: number
}

export interface AICompletionResult {
  text: string
  /** Conteúdo bruto Anthropic (pode incluir blocos tool_use). Usado pelo loop de orquestração. */
  content: Anthropic.ContentBlock[]
  /** 'end_turn' → resposta final. 'tool_use' → quer chamar tools. Outros = erro. */
  stopReason: Anthropic.Message["stop_reason"]
  model: string
  usage: AIUsage
}

export interface AIStreamCallbacks {
  /** Token de texto delta — usar pra SSE pro client */
  onText?: (delta: string) => void
  /** Delta de thinking summarizado (apenas Opus 4.5+ com display: 'summarized') */
  onThinking?: (delta: string) => void
}

export interface AIProvider {
  readonly name: string
  complete(params: AICompletionParams): Promise<AICompletionResult>
  /** Streaming: emite onText deltas durante geração, retorna resultado final */
  stream?(
    params: AICompletionParams,
    callbacks: AIStreamCallbacks
  ): Promise<AICompletionResult>
}
