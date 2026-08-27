// Persiste cada turn do /api/chat em query_telemetry (PRD §10.6, §14).
// Fire-and-forget — falhas aqui NÃO bloqueiam a resposta.

import { createClient } from "@supabase/supabase-js"
import type { ToolExecutionResult } from "./tools"

export interface TelemetryEntry {
  user_id: string
  conversation_id: string
  question: string
  response_text: string
  tools_called: Array<{
    name: string
    input: unknown
    duration_ms: number
    error?: string
  }>
  total_duration_ms: number
  tokens_input: number
  tokens_output: number
  cache_read_tokens?: number
  cache_creation_tokens?: number
  model: string
}

function _getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function logTelemetry(entry: TelemetryEntry): Promise<void> {
  const supabase = _getSupabase()
  if (!supabase) return

  try {
    const { error } = await supabase.from("query_telemetry").insert({
      user_id: entry.user_id,
      conversation_id: entry.conversation_id,
      question: entry.question,
      response_text: entry.response_text.slice(0, 5000),
      tools_called: entry.tools_called.map((t) => ({
        name: t.name,
        input: t.input,
        duration_ms: t.duration_ms,
        ...(t.error ? { error: t.error } : {}),
      })),
      total_duration_ms: entry.total_duration_ms,
      tokens_input: entry.tokens_input,
      tokens_output: entry.tokens_output,
      model: entry.model,
    })
    if (error) {
      console.warn("[telemetry] insert error:", error.message)
    }
  } catch (err) {
    console.warn(
      "[telemetry] catch:",
      err instanceof Error ? err.message : String(err)
    )
  }
}

/** Versão helper que constrói entry a partir do estado do chat route */
export function buildEntry(opts: {
  question: string
  responseText: string
  toolCalls: ToolExecutionResult[]
  totalMs: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheCreationTokens?: number
  model: string
  userId?: string
  conversationId?: string
}): TelemetryEntry {
  return {
    user_id: opts.userId ?? "anonymous",
    conversation_id: opts.conversationId ?? crypto.randomUUID(),
    question: opts.question,
    response_text: opts.responseText,
    tools_called: opts.toolCalls.map((t) => ({
      name: t.name,
      input: t.input,
      duration_ms: t.duration_ms,
      ...(t.error ? { error: t.error } : {}),
    })),
    total_duration_ms: opts.totalMs,
    tokens_input: opts.inputTokens,
    tokens_output: opts.outputTokens,
    cache_read_tokens: opts.cacheReadTokens,
    cache_creation_tokens: opts.cacheCreationTokens,
    model: opts.model,
  }
}
