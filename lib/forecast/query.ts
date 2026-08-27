// Camada 4 PRD — consulta de forecasts pré-computados.
// Fallback heurístico (média móvel 30d) quando Prophet ainda não rodou.

import { createClient } from "@supabase/supabase-js"
import { getMetric } from "@/lib/metrics/loader"

export interface ForecastPoint {
  date: string
  point: number
  lower: number | null
  upper: number | null
}

export interface ForecastResult {
  metric: string
  horizon_days: number
  as_of: string
  forecast: ForecastPoint[]
  horizon_total?: { point: number; lower: number | null; upper: number | null }
  goal?: { value: number; vs_goal_pct: number; status: string }
  model: string
  not_available?: boolean
  message?: string
}

function _supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function getForecast(
  metric: string,
  horizon_days: number = 30
): Promise<ForecastResult> {
  const supabase = _supabase()
  const { data, error } = await supabase
    .from("forecasts")
    .select("forecast_for_date, point_estimate, lower_bound, upper_bound, model, vs_goal_pct, computed_at")
    .eq("metric", metric)
    .eq("horizon_days", horizon_days)
    .order("forecast_for_date", { ascending: true })

  if (error) {
    // Tenta fallback heurístico
    const fb = await _heuristicFallback(metric, horizon_days)
    if (fb) return fb
    return _notAvailable(metric, horizon_days, `Erro Supabase: ${error.message}`)
  }
  if (!data || data.length === 0) {
    // Sem Prophet — usa fallback de média móvel
    const fb = await _heuristicFallback(metric, horizon_days)
    if (fb) return fb
    return _notAvailable(
      metric,
      horizon_days,
      "Sem forecast pré-computado nem histórico suficiente pra fallback. Verifique se a métrica tem `forecast_enabled: true` no YAML."
    )
  }

  const points: ForecastPoint[] = data.map((r) => ({
    date: r.forecast_for_date as string,
    point: Number(r.point_estimate),
    lower: r.lower_bound != null ? Number(r.lower_bound) : null,
    upper: r.upper_bound != null ? Number(r.upper_bound) : null,
  }))

  const totalPoint = points.reduce((s, p) => s + p.point, 0)
  const totalLower = points.every((p) => p.lower !== null)
    ? points.reduce((s, p) => s + (p.lower as number), 0)
    : null
  const totalUpper = points.every((p) => p.upper !== null)
    ? points.reduce((s, p) => s + (p.upper as number), 0)
    : null

  const latestVsGoal = data[data.length - 1]?.vs_goal_pct
  const goalInfo = latestVsGoal != null
    ? {
        value: 0, // metas table — preencher na próxima iteração
        vs_goal_pct: Number(latestVsGoal),
        status:
          Number(latestVsGoal) < -0.05
            ? "abaixo_da_meta"
            : Number(latestVsGoal) > 0.05
              ? "acima_da_meta"
              : "no_track",
      }
    : undefined

  return {
    metric,
    horizon_days,
    as_of: new Date().toISOString().slice(0, 10),
    forecast: points,
    horizon_total: { point: totalPoint, lower: totalLower, upper: totalUpper },
    goal: goalInfo,
    model: (data[0]?.model as string) ?? "prophet",
  }
}

function _notAvailable(
  metric: string,
  horizon_days: number,
  message: string
): ForecastResult {
  return {
    metric,
    horizon_days,
    as_of: new Date().toISOString().slice(0, 10),
    forecast: [],
    model: "n/a",
    not_available: true,
    message,
  }
}

// ============================================================================
// Fallback heurístico: média móvel últimos 30 dias × horizon
// Funciona enquanto Prophet job não roda em prod. NÃO captura sazonalidade,
// mas dá um ponto de partida razoável pra horizons curtos (7d) e razoável pra 30d.
// ============================================================================

async function _heuristicFallback(
  metric: string,
  horizon_days: number
): Promise<ForecastResult | null> {
  const m = getMetric(metric)
  if (!m) return null

  const today = new Date()
  const start = new Date(today)
  start.setUTCDate(start.getUTCDate() - 30)
  const endStr = today.toISOString().slice(0, 10)
  const startStr = start.toISOString().slice(0, 10)

  const dateFilter =
    `AND ${m.date_field} >= '${startStr}' AND ${m.date_field} <= '${endStr}'`
  const sqlBase = m.sql_template
    .replace(/\{\{date_filter\}\}/g, dateFilter)
    .replace(/\{\{dimension_filters\}\}/g, "")

  try {
    const supabase = _supabase()
    const { data, error } = await supabase.rpc("run_metric_sql", {
      query_sql: sqlBase,
    })
    if (error) return null
    const rows = (data as Array<Record<string, unknown>>) ?? []
    const total = rows.reduce((s, r) => s + Number(r.valor ?? 0), 0)
    if (total === 0) return null

    const dailyAvg = total / 30
    const points: ForecastPoint[] = []
    for (let i = 1; i <= horizon_days; i++) {
      const d = new Date(today)
      d.setUTCDate(d.getUTCDate() + i)
      points.push({
        date: d.toISOString().slice(0, 10),
        point: dailyAvg,
        // Intervalo ±25% como banda de confiança grosseira
        lower: dailyAvg * 0.75,
        upper: dailyAvg * 1.25,
      })
    }
    const totalPoint = dailyAvg * horizon_days
    return {
      metric,
      horizon_days,
      as_of: endStr,
      forecast: points,
      horizon_total: {
        point: totalPoint,
        lower: totalPoint * 0.75,
        upper: totalPoint * 1.25,
      },
      model: "naive_seasonal_fallback",
      message:
        "⚠️ Fallback heurístico: média móvel últimos 30 dias projetada linearmente. " +
        "Para forecast Prophet com sazonalidade, rodar compute_forecasts.py. " +
        `Intervalo ±25% é estimativa grosseira (não captura tendência nem sazonalidade).`,
    }
  } catch {
    return null
  }
}
