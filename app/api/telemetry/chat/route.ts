// GET /api/telemetry/chat?days=7
//
// Resume `query_telemetry` em métricas operacionais do chat:
//   - total queries / queries por dia
//   - p50 / p95 latency
//   - tokens médios (in / out) + cache hit %
//   - distribuição por modelo
//   - top tools (uso + falhas + latência média)
//   - top usuários
//   - últimas N queries com falha em tool

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface TelemetryRow {
  id: number
  user_id: string
  question: string
  tools_called: Array<{ name: string; duration_ms: number; error?: string }> | null
  total_duration_ms: number | null
  tokens_input: number | null
  tokens_output: number | null
  model: string | null
  thumbs: { value?: string; comment?: string } | null
  created_at: string
}

function _admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

function pct(arr: number[], p: number): number {
  if (arr.length === 0) return 0
  const sorted = [...arr].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return sorted[idx]
}

function safeAvg(arr: number[]): number {
  if (arr.length === 0) return 0
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const days = Math.min(Math.max(parseInt(url.searchParams.get("days") ?? "7", 10) || 7, 1), 90)

  const since = new Date()
  since.setUTCDate(since.getUTCDate() - days)

  const { data, error } = await _admin()
    .from("query_telemetry")
    .select(
      "id, user_id, question, tools_called, total_duration_ms, tokens_input, tokens_output, model, thumbs, created_at"
    )
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(5000)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const rows = (data ?? []) as TelemetryRow[]
  const total = rows.length

  const latencies = rows
    .map((r) => r.total_duration_ms ?? 0)
    .filter((n) => n > 0)
  const tokensIn = rows.map((r) => r.tokens_input ?? 0)
  const tokensOut = rows.map((r) => r.tokens_output ?? 0)

  // queries por dia (UTC date)
  const perDay = new Map<string, number>()
  for (const r of rows) {
    const day = r.created_at.slice(0, 10)
    perDay.set(day, (perDay.get(day) ?? 0) + 1)
  }
  const series = Array.from(perDay.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, count]) => ({ date, count }))

  // Tools
  type ToolAgg = { count: number; failures: number; durations: number[] }
  const toolMap = new Map<string, ToolAgg>()
  for (const r of rows) {
    if (!Array.isArray(r.tools_called)) continue
    for (const t of r.tools_called) {
      const agg = toolMap.get(t.name) ?? { count: 0, failures: 0, durations: [] }
      agg.count++
      if (t.error) agg.failures++
      if (typeof t.duration_ms === "number") agg.durations.push(t.duration_ms)
      toolMap.set(t.name, agg)
    }
  }
  const tools = Array.from(toolMap.entries())
    .map(([name, a]) => ({
      name,
      count: a.count,
      failures: a.failures,
      failure_rate: a.count > 0 ? a.failures / a.count : 0,
      avg_ms: Math.round(safeAvg(a.durations)),
      p95_ms: Math.round(pct(a.durations, 95)),
    }))
    .sort((a, b) => b.count - a.count)

  // Modelos
  const modelMap = new Map<string, number>()
  for (const r of rows) {
    const m = r.model ?? "unknown"
    modelMap.set(m, (modelMap.get(m) ?? 0) + 1)
  }
  const models = Array.from(modelMap.entries())
    .map(([model, count]) => ({ model, count }))
    .sort((a, b) => b.count - a.count)

  // Top usuários
  const userMap = new Map<string, number>()
  for (const r of rows) {
    userMap.set(r.user_id, (userMap.get(r.user_id) ?? 0) + 1)
  }
  const users = Array.from(userMap.entries())
    .map(([user_id, count]) => ({ user_id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  // Feedback
  let thumbsUp = 0
  let thumbsDown = 0
  for (const r of rows) {
    if (r.thumbs?.value === "up") thumbsUp++
    if (r.thumbs?.value === "down") thumbsDown++
  }

  // Queries com falha em qualquer tool (últimas 10)
  const recentFailures = rows
    .filter((r) =>
      Array.isArray(r.tools_called) && r.tools_called.some((t) => t.error)
    )
    .slice(0, 10)
    .map((r) => ({
      id: r.id,
      created_at: r.created_at,
      user_id: r.user_id,
      question: r.question.slice(0, 140),
      failed_tools: (r.tools_called ?? [])
        .filter((t) => t.error)
        .map((t) => ({ name: t.name, error: t.error })),
    }))

  return NextResponse.json({
    range: { days, since: since.toISOString() },
    totals: {
      queries: total,
      thumbs_up: thumbsUp,
      thumbs_down: thumbsDown,
    },
    latency_ms: {
      p50: Math.round(pct(latencies, 50)),
      p95: Math.round(pct(latencies, 95)),
      avg: Math.round(safeAvg(latencies)),
    },
    tokens: {
      avg_in: Math.round(safeAvg(tokensIn)),
      avg_out: Math.round(safeAvg(tokensOut)),
      total_in: tokensIn.reduce((a, b) => a + b, 0),
      total_out: tokensOut.reduce((a, b) => a + b, 0),
    },
    series,
    tools,
    models,
    top_users: users,
    recent_failures: recentFailures,
  })
}
