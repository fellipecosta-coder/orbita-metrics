// Anthropic Claude provider com prompt caching no system block + retry.
//
// O system prompt é grande (briefing + métricas + OKRs + eventos) e raramente
// muda dentro de uma janela de 5 minutos → caching reduz tokens em ~90% nas
// chamadas subsequentes da mesma conversa.

import Anthropic from "@anthropic-ai/sdk"
import { withRetry } from "./retry"
import type {
  AICompletionParams,
  AICompletionResult,
  AIProvider,
  AIStreamCallbacks,
} from "./provider"

const DEFAULT_MODEL = "claude-haiku-4-5"

export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic"
  private client: Anthropic
  private defaultModel: string

  constructor(opts?: { apiKey?: string; model?: string }) {
    const apiKey = opts?.apiKey ?? process.env.ANTHROPIC_API_KEY
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY não configurada")
    }
    this.client = new Anthropic({ apiKey })
    this.defaultModel =
      opts?.model ?? process.env.ANTHROPIC_MODEL ?? DEFAULT_MODEL
  }

  async complete(params: AICompletionParams): Promise<AICompletionResult> {
    const model = params.model ?? this.defaultModel

    // Normaliza messages — content pode ser string OU blocos (tool_result etc).
    const messages: Anthropic.MessageParam[] = params.messages.map((m) => ({
      role: m.role,
      content: m.content as Anthropic.MessageParam["content"],
    }))

    // cache_control no system marker cacheia tools+system juntos (tools renderizam antes).
    const baseParams: Anthropic.MessageCreateParamsNonStreaming = {
      model,
      max_tokens: params.maxTokens ?? 1024,
      system: [
        {
          type: "text",
          text: params.system,
          cache_control: { type: "ephemeral" },
        },
      ],
      ...(params.tools ? { tools: params.tools } : {}),
      ...(params.toolChoice ? { tool_choice: params.toolChoice } : {}),
      // Opus 4.7 / 4.6: thinking + effort são novos. Cast pra contornar tipos
      // mais antigos do SDK que ainda não conhecem `output_config.effort`.
      ...(params.thinking ? { thinking: params.thinking } : {}),
      ...(params.effort ? ({ output_config: { effort: params.effort } } as Record<string, unknown>) : {}),
      messages,
    }
    const response = await withRetry(() => this.client.messages.create(baseParams))

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")

    return {
      text,
      content: response.content,
      stopReason: response.stop_reason,
      model: response.model,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? undefined,
        cacheCreationTokens: response.usage.cache_creation_input_tokens ?? undefined,
      },
    }
  }

  // Streaming: emite text deltas via callback durante a geração.
  // Retorna o mesmo shape de complete() — caller fica responsável pelo
  // loop de tool_use (igual ao não-streaming).
  async stream(
    params: AICompletionParams,
    callbacks: AIStreamCallbacks
  ): Promise<AICompletionResult> {
    const model = params.model ?? this.defaultModel

    const messages: Anthropic.MessageParam[] = params.messages.map((m) => ({
      role: m.role,
      content: m.content as Anthropic.MessageParam["content"],
    }))

    // SDK retorna helper de stream com .on('text', delta => ...) + .finalMessage()
    const streamParams: Anthropic.MessageStreamParams = {
      model,
      max_tokens: params.maxTokens ?? 1024,
      system: [
        {
          type: "text",
          text: params.system,
          cache_control: { type: "ephemeral" },
        },
      ],
      ...(params.tools ? { tools: params.tools } : {}),
      ...(params.toolChoice ? { tool_choice: params.toolChoice } : {}),
      ...(params.thinking ? { thinking: params.thinking } : {}),
      ...(params.effort ? ({ output_config: { effort: params.effort } } as Record<string, unknown>) : {}),
      messages,
    }
    const sdkStream = this.client.messages.stream(streamParams)

    if (callbacks.onText) {
      sdkStream.on("text", (delta) => callbacks.onText?.(delta))
    }

    // Thinking (Opus 4.5+ com display: "summarized"): emite via streamEvent
    // pois o helper .on('thinking') só existe em SDKs muito recentes.
    if (callbacks.onThinking) {
      sdkStream.on("streamEvent", (event) => {
        if (
          event.type === "content_block_delta" &&
          (event.delta as { type?: string; thinking?: string }).type === "thinking_delta"
        ) {
          const td = (event.delta as { thinking?: string }).thinking
          if (td) callbacks.onThinking?.(td)
        }
      })
    }

    const finalMsg = await sdkStream.finalMessage()
    const text = finalMsg.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")

    return {
      text,
      content: finalMsg.content,
      stopReason: finalMsg.stop_reason,
      model: finalMsg.model,
      usage: {
        inputTokens: finalMsg.usage.input_tokens,
        outputTokens: finalMsg.usage.output_tokens,
        cacheReadTokens: finalMsg.usage.cache_read_input_tokens ?? undefined,
        cacheCreationTokens: finalMsg.usage.cache_creation_input_tokens ?? undefined,
      },
    }
  }
}

// =====================================================================
// Singleton lazy do provider · reutiliza o mesmo client HTTP entre requests
// =====================================================================

let _singleton: AnthropicProvider | null = null

export function getAnthropicProvider(): AnthropicProvider {
  if (!_singleton) _singleton = new AnthropicProvider()
  return _singleton
}

// Permite reset em testes
export function _resetAnthropicProvider(): void {
  _singleton = null
}
