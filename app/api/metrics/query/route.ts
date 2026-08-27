// POST /api/metrics/query — Camada 1 PRD: consulta a uma métrica semântica.
//
// Body:
//   {
//     metric: "receita_vendas_novas",
//     period: "last_7_days",
//     dimensions: ["closer"],            // opcional, breakdown
//     filters: [{ field: "produto", op: "in", values: ["Plano A", "Plano B"] }],
//     comparison: "previous_period"      // opcional
//   }
//
// Auth: roles 'director' | 'revops' | 'admin'

import { NextResponse } from "next/server"
import { executeMetric } from "@/lib/metrics/engine"
import type { MetricsQueryRequest } from "@/lib/metrics/types"
import { requireRoles } from "@/lib/auth/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const auth = await requireRoles(["admin", "director", "revops"])
  if ("error" in auth) return auth.error

  let body: MetricsQueryRequest
  try {
    body = (await req.json()) as MetricsQueryRequest
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }

  if (!body.metric || !body.period) {
    return NextResponse.json(
      { error: "Campos obrigatórios: metric, period" },
      { status: 400 }
    )
  }

  try {
    const result = await executeMetric(body)
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    console.error(`[/api/metrics/query] erro (user=${auth.user.email}):`, message)
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
