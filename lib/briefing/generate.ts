// Geração do briefing diário (Camada 5 PRD) — lógica compartilhada.
//
// Consumida por:
//   - GET  /api/cron/daily-briefing       (Vercel cron, auth CRON_SECRET)
//   - POST /api/admin/briefings/generate  (disparo manual, auth sessão admin)
//
// Isola a regra de negócio dos dois route handlers pra não duplicar e pra
// manter o disparo manual independente da proteção do endpoint do cron.

import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { getAllMetrics } from "@/lib/metrics/loader"
import { executeMetric } from "@/lib/metrics/engine"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySupabase = SupabaseClient<any, any, any>

// BRT = UTC-3
function todayBRT(): string {
  const brt = new Date(Date.now() - 3 * 60 * 60 * 1000)
  return brt.toISOString().slice(0, 10)
}
function yesterdayBRT(): string {
  const brt = new Date(Date.now() - 3 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000)
  return brt.toISOString().slice(0, 10)
}
function dateNDaysAgoBRT(n: number): string {
  const brt = new Date(Date.now() - 3 * 60 * 60 * 1000 - n * 24 * 60 * 60 * 1000)
  return brt.toISOString().slice(0, 10)
}
function dateNDaysAheadBRT(n: number): string {
  const brt = new Date(Date.now() - 3 * 60 * 60 * 1000 + n * 24 * 60 * 60 * 1000)
  return brt.toISOString().slice(0, 10)
}

interface MetricResult {
  valor_ontem: number | null
  baseline_30d: number | null
  delta_pct: number | null
  status: "ok" | "anomalia_alta" | "anomalia_baixa" | "no_data"
  z_score?: number
}

async function computeMetricForBriefing(metricName: string): Promise<MetricResult> {
  try {
    const yest = yesterdayBRT()
    const [yesterdayResp, baselineResp] = await Promise.all([
      executeMetric({ metric: metricName, period: "yesterday" }),
      executeMetric({
        metric: metricName,
        period: "custom",
        start_date: dateNDaysAgoBRT(30),
        end_date: yest,
      }),
    ])

    const valorOntem = yesterdayResp.total ?? null
    const baseline30dSum = baselineResp.total ?? null
    const baseline = baseline30dSum !== null ? baseline30dSum / 30 : null

    if (valorOntem === null || valorOntem === 0) {
      return { valor_ontem: valorOntem, baseline_30d: baseline, delta_pct: null, status: "no_data" }
    }

    let deltaPct: number | null = null
    let status: MetricResult["status"] = "ok"
    let zScore: number | undefined

    if (baseline !== null && baseline !== 0) {
      deltaPct = (valorOntem - baseline) / baseline
      if (Math.abs(deltaPct) > 0.5) {
        status = deltaPct > 0 ? "anomalia_alta" : "anomalia_baixa"
        zScore = Math.round((deltaPct / 0.2) * 100) / 100
      }
    }

    return {
      valor_ontem: valorOntem,
      baseline_30d: baseline,
      delta_pct: deltaPct,
      status,
      ...(zScore !== undefined ? { z_score: zScore } : {}),
    }
  } catch {
    return { valor_ontem: null, baseline_30d: null, delta_pct: null, status: "no_data" }
  }
}

const PLAYBOOK_MAP: Record<string, string> = {
  taxa_no_show: "spike_no_show",
  taxa_conversao_agendamento_venda: "queda_conversao_sdr",
  receita_total: "desvio_receita_meta",
  receita_vendas_novas: "desvio_receita_meta",
  pipeline_aberto: "queda_pipeline",
}

interface EventRow {
  data_inicio: string
  tipo: string
  dominio: string
  titulo: string
  descricao: string | null
  metricas_afetadas?: string[]
  impacto_esperado?: unknown
}

async function fetchEvents(supabase: AnySupabase, today: string) {
  const [recentRes, upcomingRes] = await Promise.all([
    supabase
      .from("eventos_negocio")
      .select("data_inicio, tipo, dominio, titulo, descricao, metricas_afetadas, impacto_esperado")
      .gte("data_inicio", dateNDaysAgoBRT(7))
      .lte("data_inicio", today)
      .order("data_inicio", { ascending: false })
      .limit(20),
    supabase
      .from("eventos_negocio")
      .select("data_inicio, tipo, dominio, titulo, descricao")
      .gte("data_inicio", today)
      .lte("data_inicio", dateNDaysAheadBRT(7))
      .order("data_inicio", { ascending: true })
      .limit(20),
  ])
  const normalize = (e: EventRow) => ({
    ...e,
    data_inicio: typeof e.data_inicio === "string" ? e.data_inicio : String(e.data_inicio),
  })
  return {
    recent: ((recentRes.data ?? []) as EventRow[]).map(normalize),
    upcoming: ((upcomingRes.data ?? []) as EventRow[]).map(normalize),
  }
}

async function fetchOKRs(supabase: AnySupabase): Promise<Array<{ kr: string; status: string }>> {
  const { data } = await supabase
    .from("business_context_docs")
    .select("content")
    .eq("type", "okr")
    .limit(1)
    .maybeSingle()

  const content = (data as { content?: string } | null)?.content
  if (!content) return []
  const krs: Array<{ kr: string; status: string }> = []
  for (const block of content.split("\n### ")) {
    if (!block.includes("KR")) continue
    const firstLine = block.split("\n")[0].trim()
    if (!firstLine.startsWith("KR") && !firstLine.slice(0, 10).includes("KR")) continue
    krs.push({ kr: firstLine, status: "tracking" })
  }
  return krs.slice(0, 10)
}

export interface BriefingResult {
  success: boolean
  data: string
  status: "ok" | "partial" | "failed"
  metricas_computadas: number
  anomalias: number
  duration_ms: number
  error?: string
}

/**
 * Gera (ou regenera) o briefing de uma data e faz upsert em daily_briefings.
 * targetDate default = hoje BRT. Idempotente (onConflict: data).
 */
export async function generateBriefing(targetDate?: string): Promise<BriefingResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return { success: false, data: targetDate ?? "", status: "failed", metricas_computadas: 0, anomalias: 0, duration_ms: 0, error: "Supabase não configurado" }
  }

  const date = targetDate ?? todayBRT()
  const t0 = Date.now()
  const supabase = createClient(url, key, { auth: { persistSession: false } })

  const criticalDaily = getAllMetrics().filter(
    (m) => m.critical && m.discussion_cadence.includes("diario")
  )

  const [metricsResults, eventsData, okrs] = await Promise.all([
    Promise.all(
      criticalDaily.map(async (m) => ({
        name: m.metric,
        result: await computeMetricForBriefing(m.metric),
      }))
    ),
    fetchEvents(supabase as AnySupabase, date),
    fetchOKRs(supabase as AnySupabase),
  ])

  const metricasDiarias: Record<string, MetricResult> = {}
  const anomalias: Array<{
    metrica: string
    severidade: string
    valor: number | null
    baseline_30d: number | null
    delta_pct: number | null
    z_score?: number
    playbook_sugerido?: string
  }> = []

  let failedCount = 0
  for (const { name, result } of metricsResults) {
    if (result.status === "no_data") {
      failedCount++
      continue
    }
    metricasDiarias[name] = result
    if (result.status.startsWith("anomalia")) {
      anomalias.push({
        metrica: name,
        severidade: result.status === "anomalia_alta" ? "alta" : "baixa",
        valor: result.valor_ontem,
        baseline_30d: result.baseline_30d,
        delta_pct: result.delta_pct,
        ...(result.z_score !== undefined ? { z_score: result.z_score } : {}),
        ...(PLAYBOOK_MAP[name] ? { playbook_sugerido: PLAYBOOK_MAP[name] } : {}),
      })
    }
  }

  const status: BriefingResult["status"] =
    failedCount === criticalDaily.length ? "failed" :
    failedCount > 0 ? "partial" : "ok"

  const durationMs = Date.now() - t0

  const payload = {
    data: date,
    metricas_diarias: metricasDiarias,
    anomalias,
    vitorias_24h: [],
    pontos_atencao: [],
    eventos_recentes_7d: eventsData.recent,
    eventos_proximos_7d: eventsData.upcoming,
    forecasts_resumo: {},
    okrs_status: okrs,
    _meta: {
      generated_at: new Date().toISOString(),
      status,
      metricas_computadas: metricsResults.length - failedCount,
      metricas_falhas: failedCount,
    },
  }

  const { error: upsertError } = await supabase
    .from("daily_briefings")
    .upsert({
      data: date,
      payload,
      generated_at: new Date().toISOString(),
      generation_duration_ms: durationMs,
      status,
    }, { onConflict: "data" })

  if (upsertError) {
    return { success: false, data: date, status: "failed", metricas_computadas: metricsResults.length - failedCount, anomalias: anomalias.length, duration_ms: durationMs, error: `Upsert falhou: ${upsertError.message}` }
  }

  return {
    success: true,
    data: date,
    status,
    metricas_computadas: metricsResults.length - failedCount,
    anomalias: anomalias.length,
    duration_ms: durationMs,
  }
}
