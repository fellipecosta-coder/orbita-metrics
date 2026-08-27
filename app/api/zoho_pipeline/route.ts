// GET /api/zoho_pipeline?year=&month= — visão do pipeline aberto.
//
// Fork de portfólio: deals sintéticos derivados dos agendamentos do período.
// Em produção a origem era o CRM (fonte secundária, ver docs/FONTES.md).
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildPipeline } from "@/lib/demo/payload-summaries"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const url = new URL(req.url)
  const now = new Date()
  const year = parseInt(url.searchParams.get("year") ?? String(now.getFullYear()), 10)
  const month = parseInt(url.searchParams.get("month") ?? String(now.getMonth() + 1), 10)
  return NextResponse.json(buildPipeline(resolvePeriod("month", year, month)))
}
