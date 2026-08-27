// GET /api/forecast?metric=&horizon_days=30 — projeção com banda de incerteza.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { buildForecast } from "@/lib/demo/payload-misc"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const u = new URL(req.url)
  const metric = u.searchParams.get("metric") ?? "receita_total"
  const h = Number(u.searchParams.get("horizon_days") ?? 30)
  if (![7, 30, 90].includes(h)) {
    return NextResponse.json({ error: "horizon_days deve ser 7, 30 ou 90" }, { status: 400 })
  }
  return NextResponse.json(buildForecast(metric, h))
}
