// GET /api/comercial_daily?periodo=mtd — série diária de vendas e agendamentos.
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
  const periodo = url.searchParams.get("periodo") ?? "mtd"
  return NextResponse.json(
    buildComercialDaily(
      resolvePeriod(periodo === "this_month" ? "month" : periodo, now.getFullYear(), now.getMonth() + 1),
    ),
  )
}
