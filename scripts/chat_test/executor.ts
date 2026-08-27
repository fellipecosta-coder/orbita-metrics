// Executor V2 — replica o flow real do /api/chat com:
// - tools definitions importadas de lib/chat/tools
// - tool execution loop (max 8 iterações)
// - mocks de tools (lib/chat/tool_mocks)

import { Anthropic } from "@anthropic-ai/sdk"
import { writeFile, mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import { QUESTIONS, type TestQuestion } from "./questions"
import { buildSystemPrompt } from "../../lib/chat/system-prompt"
import { tools } from "../../lib/chat/tools"
import { mockTool } from "./tool_mocks"

const MODEL = process.env.CLAUDE_MODEL_PRIMARY ?? "claude-opus-4-7"
const MAX_TOOL_ITERATIONS = 8

interface Result {
  id: string
  category: string
  question: string
  intent: string
  followsUp?: string
  response: string
  tools_called: string[]
  duration_ms: number
  input_tokens: number
  output_tokens: number
  cache_read: number
  cache_creation: number
  iterations: number
  stop_reason: string | null
  error?: string
}

function parseArgs() {
  const args = process.argv.slice(2)
  let limit = QUESTIONS.length
  let concurrency = 6
  let out = "out/chat_test_run.json"
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--limit") limit = parseInt(args[++i], 10)
    else if (args[i] === "--concurrency") concurrency = parseInt(args[++i], 10)
    else if (args[i] === "--out") out = args[++i]
  }
  return { limit, concurrency, out }
}

async function ask(
  client: Anthropic,
  system: string,
  q: TestQuestion,
  priorResponses: Map<string, Result>
): Promise<Result> {
  const start = Date.now()
  const toolsCalled: string[] = []
  let totalInput = 0
  let totalOutput = 0
  let totalCacheRead = 0
  let totalCacheCreation = 0
  let iterations = 0

  try {
    const messages: Anthropic.MessageParam[] = []
    if (q.followsUp && priorResponses.has(q.followsUp)) {
      const prior = priorResponses.get(q.followsUp)!
      const parentQ = QUESTIONS.find((x) => x.id === q.followsUp)!
      // 2 níveis de continuidade quando aplicável
      if (parentQ.followsUp && priorResponses.has(parentQ.followsUp)) {
        const gp = priorResponses.get(parentQ.followsUp)!
        const gpQ = QUESTIONS.find((x) => x.id === parentQ.followsUp)!
        messages.push({ role: "user", content: gpQ.question })
        messages.push({ role: "assistant", content: gp.response || " " })
      }
      messages.push({ role: "user", content: parentQ.question })
      messages.push({ role: "assistant", content: prior.response || " " })
    }
    messages.push({ role: "user", content: q.question })

    let finalText = ""
    let stopReason: string | null = null

    for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
      iterations = iter + 1
      const r = await client.messages.create({
        model: MODEL,
        max_tokens: 2048,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        thinking: { type: "adaptive", display: "summarized" } as Anthropic.ThinkingConfigParam,
        ...({ output_config: { effort: "low" } } as Record<string, unknown>),
        tools: tools as Anthropic.Tool[],
        messages,
      })

      totalInput += r.usage.input_tokens
      totalOutput += r.usage.output_tokens
      totalCacheRead += r.usage.cache_read_input_tokens ?? 0
      totalCacheCreation += r.usage.cache_creation_input_tokens ?? 0
      stopReason = r.stop_reason

      // Coleta texto produzido nessa iteração
      const textBlocks = r.content.filter((b): b is Anthropic.TextBlock => b.type === "text")
      const texts = textBlocks.map((b) => b.text).filter((t) => t.trim())
      if (texts.length > 0) finalText = texts.join("\n")

      const toolUses = r.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")

      if (r.stop_reason !== "tool_use" || toolUses.length === 0) {
        break
      }

      // Empurra resposta do assistant + resultados de tools
      messages.push({ role: "assistant", content: r.content })

      const toolResults: Anthropic.ToolResultBlockParam[] = toolUses.map((tu) => {
        toolsCalled.push(tu.name)
        const result = mockTool(tu.name, tu.input)
        return {
          type: "tool_result",
          tool_use_id: tu.id,
          content: JSON.stringify(result),
        }
      })

      messages.push({ role: "user", content: toolResults })
    }

    return {
      id: q.id,
      category: q.category,
      question: q.question,
      intent: q.intent,
      followsUp: q.followsUp,
      response: finalText,
      tools_called: toolsCalled,
      duration_ms: Date.now() - start,
      input_tokens: totalInput,
      output_tokens: totalOutput,
      cache_read: totalCacheRead,
      cache_creation: totalCacheCreation,
      iterations,
      stop_reason: stopReason,
    }
  } catch (err) {
    return {
      id: q.id,
      category: q.category,
      question: q.question,
      intent: q.intent,
      followsUp: q.followsUp,
      response: "",
      tools_called: toolsCalled,
      duration_ms: Date.now() - start,
      input_tokens: totalInput,
      output_tokens: totalOutput,
      cache_read: totalCacheRead,
      cache_creation: totalCacheCreation,
      iterations,
      stop_reason: null,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

async function main() {
  const { limit, concurrency, out } = parseArgs()

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY ausente")
  const client = new Anthropic({ apiKey })

  console.log("→ Construindo system prompt…")
  const system = await buildSystemPrompt("ferramentas@orbitaedu.com.br")
  console.log(`  ${system.length} chars (~${Math.round(system.length / 4)} tokens)`)
  console.log(`  ${tools.length} tools disponíveis`)

  const questions = QUESTIONS.slice(0, limit)
  console.log(`→ Rodando ${questions.length} perguntas (${concurrency} concorrentes, max ${MAX_TOOL_ITERATIONS} iters)…`)

  const results: Result[] = []
  const responses = new Map<string, Result>()

  const standalone = questions.filter((q) => !q.followsUp)
  const continuity = questions.filter((q) => q.followsUp)

  const t0 = Date.now()
  let done = 0
  for (let i = 0; i < standalone.length; i += concurrency) {
    const batch = standalone.slice(i, i + concurrency)
    const batchResults = await Promise.all(batch.map((q) => ask(client, system, q, responses)))
    for (const r of batchResults) {
      results.push(r)
      responses.set(r.id, r)
      done++
      const status = r.error ? `❌ ${r.error.slice(0, 40)}` : `${(r.duration_ms / 1000).toFixed(1)}s ${r.iterations}it ${r.tools_called.length}tc`
      console.log(`  [${done}/${standalone.length + continuity.length}] ${r.id} ${r.category.padEnd(18)} ${status}`)
    }
  }

  for (const q of continuity) {
    const r = await ask(client, system, q, responses)
    results.push(r)
    responses.set(r.id, r)
    done++
    const status = r.error ? `❌ ${r.error.slice(0, 40)}` : `${(r.duration_ms / 1000).toFixed(1)}s ${r.iterations}it ${r.tools_called.length}tc`
    console.log(`  [${done}/${standalone.length + continuity.length}] ${r.id} ${r.category.padEnd(18)} ${status}`)
  }

  const totalMs = Date.now() - t0
  const okResults = results.filter((r) => !r.error && r.response)
  const summary = {
    timestamp: new Date().toISOString(),
    model: MODEL,
    total: results.length,
    failed: results.filter((r) => r.error).length,
    empty_response: results.filter((r) => !r.error && !r.response).length,
    avg_duration_ms: Math.round(okResults.reduce((s, r) => s + r.duration_ms, 0) / Math.max(1, okResults.length)),
    total_wall_clock_ms: totalMs,
    total_input_tokens: results.reduce((s, r) => s + r.input_tokens, 0),
    total_output_tokens: results.reduce((s, r) => s + r.output_tokens, 0),
    total_cache_read: results.reduce((s, r) => s + r.cache_read, 0),
    total_tool_calls: results.reduce((s, r) => s + r.tools_called.length, 0),
    avg_iterations: +(results.reduce((s, r) => s + r.iterations, 0) / results.length).toFixed(2),
    system_prompt_chars: system.length,
  }

  console.log("\n=== Resumo ===")
  console.log(`  Wall clock:    ${(totalMs / 1000).toFixed(1)}s`)
  console.log(`  Sucessos:      ${okResults.length}/${results.length} (vazias: ${summary.empty_response})`)
  console.log(`  Avg/query:     ${(summary.avg_duration_ms / 1000).toFixed(1)}s`)
  console.log(`  Avg iter:      ${summary.avg_iterations}`)
  console.log(`  Total tools:   ${summary.total_tool_calls}`)
  console.log(`  Input tot:     ${summary.total_input_tokens.toLocaleString()}`)
  console.log(`  Output tot:    ${summary.total_output_tokens.toLocaleString()}`)
  console.log(`  Cache read:    ${summary.total_cache_read.toLocaleString()}`)

  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify({ summary, results }, null, 2), "utf8")
  console.log(`\n✓ Salvo: ${out}`)
}

void main().catch((err) => {
  console.error("FALHA:", err)
  process.exit(1)
})
