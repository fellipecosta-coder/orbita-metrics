// GET /api/funnel_analysis?year=2026&month=8
//
// Análise A/B/C/D: como cada faixa de score de lead atravessa o funil, onde
// desqualifica e quanto fatura.
//
// Fork de portfólio: agregações em memória sobre o dataset sintético.

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildFunnelAnalysis } from "@/lib/demo/payload-funnel"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const now = new Date()
  const year = parseInt(url.searchParams.get("year") ?? String(now.getFullYear()), 10)
  const month = parseInt(url.searchParams.get("month") ?? String(now.getMonth() + 1), 10)
  const p = url.searchParams.get("period") ?? "month"

  try {
    return NextResponse.json(buildFunnelAnalysis(resolvePeriod(p, year, month)))
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
