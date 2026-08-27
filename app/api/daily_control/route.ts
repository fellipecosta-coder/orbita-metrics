// GET /api/daily_control — controle diário do time comercial.
// Fork de portfólio: mesmo shape da série diária, servido do dataset sintético.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildComercialDaily } from "@/lib/demo/payload-misc"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const url = new URL(req.url)
  const now = new Date()
  const year = parseInt(url.searchParams.get("year") ?? String(now.getFullYear()), 10)
  const month = parseInt(url.searchParams.get("month") ?? String(now.getMonth() + 1), 10)
  return NextResponse.json(buildComercialDaily(resolvePeriod("month", year, month)))
}
