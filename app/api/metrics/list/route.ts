// GET /api/metrics/list — retorna lista resumida de métricas disponíveis.
// Usado pelo system prompt do /api/chat pra alimentar Claude com o que existe.

import { NextResponse } from "next/server"
import { listMetrics } from "@/lib/metrics/loader"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  try {
    const metrics = listMetrics()
    return NextResponse.json({ metrics, count: metrics.length })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
