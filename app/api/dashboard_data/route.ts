// GET /api/dashboard_data?period=month&year=2026&month=8
//
// Fork de portfólio: serve do dataset sintético em memória (lib/demo).
// Na versão de produção este handler montava ~10 queries SQL em paralelo e as
// executava no Postgres via a função `run_metric_sql`; o shape da resposta é o
// mesmo, então o frontend não distingue as duas origens.
//
// Escopo preservado da produção: o dashboard /comercial considera apenas vendas
// novas — renovações e ascensões aparecem em /aquisicao-global.

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildDashboardData } from "@/lib/demo/payload-dashboard"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const now = new Date()
  const p = url.searchParams.get("period") ?? "month"
  const year = parseInt(url.searchParams.get("year") ?? String(now.getFullYear()), 10)
  const month = parseInt(url.searchParams.get("month") ?? String(now.getMonth() + 1), 10)
  const quarter = url.searchParams.get("quarter") ?? undefined
  const semester = parseInt(url.searchParams.get("semester") ?? "1", 10)

  try {
    const period = resolvePeriod(p, year, month, quarter, semester, {
      start: url.searchParams.get("start"),
      end: url.searchParams.get("end"),
    })
    return NextResponse.json(buildDashboardData(period))
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
