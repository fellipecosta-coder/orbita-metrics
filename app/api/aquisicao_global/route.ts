// GET /api/aquisicao_global?periodo=mtd
//
// Funil de receita consolidado: todos os tipos de venda (Nova, Renovação,
// Ascensão) mais ingressos de evento — diferente de /comercial, que olha só
// vendas novas.
//
// Fork de portfólio: os dados vêm do dataset sintético em memória. Em produção
// este handler rodava ~16 queries em paralelo sobre a VIEW `hub` no Postgres.

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildAquisicaoGlobal } from "@/lib/demo/payload-aquisicao"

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
    return NextResponse.json(buildAquisicaoGlobal(period, periodo))
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
