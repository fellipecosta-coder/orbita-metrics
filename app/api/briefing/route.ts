// GET /api/briefing?date=YYYY-MM-DD — briefing diário.
// Fork de portfólio: gerado a partir do dataset, sem chamada de LLM nem banco.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildDashboardData } from "@/lib/demo/payload-dashboard"

export const runtime = "nodejs"

const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const requested =
    new URL(req.url).searchParams.get("date") ?? new Date().toISOString().slice(0, 10)
  const now = new Date()
  const d = buildDashboardData(resolvePeriod("month", now.getFullYear(), now.getMonth() + 1))
  const k = d.kpis

  return NextResponse.json({
    data: requested,
    resumo:
      `Faturamento de ${brl(k.faturamento)} no mês (${d.metas.pct_faturamento}% da meta), ` +
      `com ${k.volume_vendas} vendas e ticket médio de ${brl(k.ticket_medio)}. ` +
      `Ritmo ${d.pace_status.replace("_", " ")}.`,
    destaques: [
      `${k.total_leads} leads e ${k.total_agendamentos} agendamentos no período.`,
      `Conversão agendamento → venda em ${k.taxa_conversao}%.`,
      `Top closer: ${d.closers[0]?.name ?? "—"} (${brl(d.closers[0]?.faturamento ?? 0)}).`,
    ],
    metricas_computadas: 12,
    anomalias: 0,
    _meta: {
      generated_at: new Date().toISOString(),
      status: "ok",
      stale: false,
      source: "dataset sintético (demo)",
    },
  })
}
