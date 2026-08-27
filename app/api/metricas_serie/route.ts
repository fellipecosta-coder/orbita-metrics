// GET /api/metricas_serie?granularidade=daily&period=mtd — série temporal genérica.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { slice, groupBy, daysOf, sum } from "@/lib/demo/aggregate"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const gran = url.searchParams.get("granularidade") ?? "daily"
  const now = new Date()
  const period = resolvePeriod(
    url.searchParams.get("period") ?? "month",
    now.getFullYear(),
    now.getMonth() + 1,
  )

  const cur = slice(period)
  const vPorDia = groupBy(cur.vendas, (v) => v.data)
  const lPorDia = groupBy(cur.leads, (l) => l.data)
  const aPorDia = groupBy(cur.agendamentos, (a) => a.data)

  const data = daysOf(period).map((dia) => {
    const vs = vPorDia.get(dia) ?? []
    return {
      dia,
      leads: (lPorDia.get(dia) ?? []).length,
      agendamentos: (aPorDia.get(dia) ?? []).length,
      vendas: vs.length,
      faturamento: sum(vs.map((v) => v.receita)),
      cash: sum(vs.map((v) => v.cash)),
    }
  })

  return NextResponse.json({
    granularidade: gran,
    period: { start: period.start, end: period.end },
    source: "demo_dataset",
    data,
  })
}
