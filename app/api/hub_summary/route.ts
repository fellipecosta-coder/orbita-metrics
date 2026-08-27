// GET /api/hub_summary — consolida os 5 cards setoriais do /hub numa chamada.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import {
  buildComercialSummary, buildMarketingSummary, buildProdutoSummary,
  buildEventosSummary, buildRHSummary,
} from "@/lib/demo/payload-summaries"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const now = new Date()
  const period = resolvePeriod("month", now.getFullYear(), now.getMonth() + 1)
  return NextResponse.json({
    comercial: buildComercialSummary(period),
    marketing: buildMarketingSummary(period),
    rh: buildRHSummary(),
    produto: buildProdutoSummary(period),
    eventos: buildEventosSummary(period),
    timestamp: new Date().toISOString(),
  })
}
