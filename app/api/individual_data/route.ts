// GET /api/individual_data?name=&role=sdr|closer — painel de uma pessoa.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildIndividual } from "@/lib/demo/payload-misc"
import { SDRS } from "@/lib/demo/dataset"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const url = new URL(req.url)
  const now = new Date()
  const name = url.searchParams.get("name") ?? SDRS[0]
  const role = url.searchParams.get("role") ?? "sdr"
  const year = parseInt(url.searchParams.get("year") ?? String(now.getFullYear()), 10)
  const month = parseInt(url.searchParams.get("month") ?? String(now.getMonth() + 1), 10)
  return NextResponse.json(buildIndividual(resolvePeriod("month", year, month), name, role))
}
