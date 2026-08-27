// GET /api/marketing?periodo=mtd — dashboard de marketing em 4 abas.
//
// Fork de portfólio: campanhas e investimento sintéticos, coerentes com o
// volume de leads do dataset. Taxas neste contrato são frações (0–1).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildMarketing } from "@/lib/demo/payload-marketing"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const periodo = url.searchParams.get("periodo") ?? "mtd"
  const now = new Date()

  try {
    const period = resolvePeriod(
      periodo === "this_month" ? "month" : periodo,
      now.getFullYear(),
      now.getMonth() + 1,
    )
    return NextResponse.json(buildMarketing(period))
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
