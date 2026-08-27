// GET /api/produto?periodo=mtd — saúde da carteira (CS) e receita recorrente.
//
// Fork de portfólio: carteira sintética derivada do histórico de vendas novas
// do dataset. Em produção esta view cruzava o hub comercial com uma base
// separada de produto (profiles + health_scores).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildProduto } from "@/lib/demo/payload-produto"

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
    return NextResponse.json(buildProduto(period))
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
