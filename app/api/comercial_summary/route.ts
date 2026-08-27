// GET /api/comercial_summary — card comercial no /hub.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildComercialSummary } from "@/lib/demo/payload-summaries"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const now = new Date()
  return NextResponse.json(
    buildComercialSummary(resolvePeriod("month", now.getFullYear(), now.getMonth() + 1)),
  )
}
