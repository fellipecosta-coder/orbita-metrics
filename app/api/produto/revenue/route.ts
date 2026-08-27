// GET /api/produto/revenue
// Receita CS no período: Realizado (montante), Cash Collected, Forecast, MRR
// estimado, e breakdown por tipo_venda (renovação / ascensão).
//
// FONTE (2026-06-16): a receita de PERÍODO vem do HUB PRINCIPAL (VIEW `hub`,
// canônico, deduplicado pela migration 022, ATUAL) — não mais de PRODUTO.vendas
// (Hub da Trilha), cujo sync parou de alimentar em abril/2026 (zerava o card).
// MRR estimado + base_ativa seguem do `profiles` da Trilha (que está atual).
//
// LACUNA conhecida: o ramo CS do hub só carrega Renovação/Ascensão. 'Novo cliente'
// CS (trilha nova) NÃO está no hub canônico → `breakdown_tipo.novos` fica zero
// e `_gaps` sinaliza. Cash collected não é rastreado p/ CS no hub (receita NULL no
// ramo CS) → cash_total = 0 / delta_cash_pct = null.

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { hubTrilhaClient, fetchAll } from "@/lib/produto/clients"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod, previousPeriod } from "@/lib/metrics/periods"
import { ESTAGIOS_ATIVOS, type Profile } from "@/lib/produto/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MS_DAY = 24 * 60 * 60 * 1000

function _mainSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase principal: config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

async function _runSql<T = unknown>(sql: string): Promise<T[]> {
  const { data, error } = await _mainSupabase().rpc("run_metric_sql", { query_sql: sql })
  if (error) throw new Error(error.message)
  return (data ?? []) as T[]
}

function monthsForOferta(oferta: string | null, produto: string | null): number {
  const o = (oferta || "").toLowerCase()
  if (o === "semestral") return 6
  if (o === "anual") return 12
  const p = (produto || "").toLowerCase()
  if (p.includes("semestral")) return 6
  if (p.includes("anual")) return 12
  return 12
}

type CSRow = { tipo_venda: string; montante: number; cash: number; dia: string | null }

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const periodo = (url.searchParams.get("periodo") ?? "mtd") as
    | "mtd" | "this_month" | "last_30_days" | "this_quarter" | "ytd"

  try {
    const period = resolvePeriod(periodo)
    const prev = previousPeriod(period.start, period.end)

    // ── Receita CS do período — HUB PRINCIPAL (Renovação + Ascensão) ──
    const CS_TIPOS = "tipo_venda IN ('Renovacao', 'Ascensao')"
    const rows = await _runSql<CSRow>(
      `SELECT tipo_venda, COALESCE(valor, 0)::numeric AS montante, COALESCE(receita, 0)::numeric AS cash, data_referencia_fechamento_date::text AS dia FROM hub WHERE ${CS_TIPOS} AND data_referencia_fechamento_date >= '${period.start}' AND data_referencia_fechamento_date <= '${period.end}'`
    )
    const prevRows = await _runSql<{ montante: number }>(
      `SELECT COALESCE(SUM(valor), 0)::numeric AS montante FROM hub WHERE ${CS_TIPOS} AND data_referencia_fechamento_date >= '${prev.start}' AND data_referencia_fechamento_date <= '${prev.end}'`
    )

    const totalMontante = rows.reduce((s, r) => s + Number(r.montante ?? 0), 0)
    const totalCash = rows.reduce((s, r) => s + Number(r.cash ?? 0), 0)
    const prevMontante = Number(prevRows[0]?.montante ?? 0)

    // Forecast linear (só faz sentido p/ month-to-date / quarter-to-date)
    let forecast: number | null = null
    if (periodo === "mtd" || periodo === "this_month" || periodo === "this_quarter") {
      const s = new Date(period.start + "T00:00:00Z").getTime()
      const e = new Date(period.end + "T00:00:00Z").getTime()
      const now = Date.now()
      const diasPassados = Math.max(1, Math.round((now - s) / MS_DAY))
      const diasTotal =
        periodo === "this_quarter"
          ? Math.round((e + MS_DAY * 90 - s) / MS_DAY)
          : (() => {
              const d = new Date(s)
              return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
            })()
      forecast = (totalMontante / diasPassados) * diasTotal
    }

    // Breakdown por tipo_venda (hub canônico usa 'Renovacao'/'Ascensao')
    function totals(items: CSRow[]) {
      return {
        qtd: items.length,
        montante: items.reduce((s, r) => s + Number(r.montante ?? 0), 0),
        cash: items.reduce((s, r) => s + Number(r.cash ?? 0), 0),
      }
    }
    const renovacoes = rows.filter((r) => r.tipo_venda === "Renovacao")
    const ascensoes = rows.filter((r) => r.tipo_venda === "Ascensao")

    // MRR estimado + base ativa — `profiles` da Trilha (atual). Resiliente:
    // se o Hub da Trilha estiver fora, segue só com a receita do hub principal.
    let mrrEstimado = 0
    let baseAtiva = 0
    let profilesOk = true
    try {
      const profiles = await fetchAll<Profile>(
        hubTrilhaClient(),
        "profiles",
        "id,produto,oferta,estagio,avg_revenue",
      )
      const ativas = profiles.filter(
        (p) => p.estagio !== null && ESTAGIOS_ATIVOS.has(p.estagio) && p.produto !== null,
      )
      baseAtiva = ativas.length
      for (const p of ativas) {
        const meses = monthsForOferta(p.oferta, p.produto)
        const arpu = Number(p.avg_revenue ?? 0)
        if (arpu > 0) mrrEstimado += arpu / meses
      }
    } catch {
      profilesOk = false
    }

    // Daily breakdown (pra gráfico)
    const daily = new Map<string, { montante: number; cash: number; qtd: number }>()
    for (const r of rows) {
      if (!r.dia) continue
      const cur = daily.get(r.dia) ?? { montante: 0, cash: 0, qtd: 0 }
      cur.montante += Number(r.montante ?? 0)
      cur.cash += Number(r.cash ?? 0)
      cur.qtd += 1
      daily.set(r.dia, cur)
    }
    const dailyArr = Array.from(daily.entries())
      .map(([dia, v]) => ({ dia, ...v }))
      .sort((a, b) => a.dia.localeCompare(b.dia))

    return NextResponse.json({
      period,
      previous_period: prev,
      kpis: {
        montante_total: totalMontante,
        cash_total: totalCash,
        forecast_montante: forecast,
        delta_montante_pct: prevMontante > 0 ? (totalMontante - prevMontante) / prevMontante : null,
        delta_cash_pct: null, // hub não rastreia cash collected p/ CS (receita NULL no ramo CS)
        mrr_estimado: Number(mrrEstimado.toFixed(2)),
        base_ativa: baseAtiva,
      },
      breakdown_tipo: {
        novos: { qtd: 0, montante: 0, cash: 0 }, // 'Novo cliente' CS não está no hub canônico (lacuna)
        renovacoes: totals(renovacoes),
        ascensoes: totals(ascensoes),
      },
      daily: dailyArr,
      _source: {
        receita_periodo: "hub_principal (cs_renovacoes_ascensoes, deduplicado)",
        mrr_base: profilesOk ? "produto_supabase.profiles" : "indisponível",
        gaps: [
          "'Novo cliente' CS (trilha nova) não está no hub canônico → novos = 0",
          "cash collected não rastreado p/ CS no hub → cash_total reflete só o que houver",
        ],
      },
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
