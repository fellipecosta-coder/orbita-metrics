// GET /api/eventos_summary — card de eventos no /hub.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildEventosSummary } from "@/lib/demo/payload-summaries"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const now = new Date()
  return NextResponse.json(
    buildEventosSummary(resolvePeriod("month", now.getFullYear(), now.getMonth() + 1)),
  )
}
