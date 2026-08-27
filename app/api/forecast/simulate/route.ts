// POST /api/forecast/simulate — Camada 4 PRD §8.5.

import { NextResponse } from "next/server"
import { simulateScenario } from "@/lib/forecast/simulate"
import { getAuthUser } from "@/lib/auth/server"
import type { SimulateRequest } from "@/lib/forecast/simulate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  let body: SimulateRequest
  try {
    body = (await req.json()) as SimulateRequest
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }
  if (!body.metric || !Array.isArray(body.scenarios) || body.scenarios.length === 0) {
    return NextResponse.json(
      { error: "metric e scenarios (array não vazio) são obrigatórios" },
      { status: 400 }
    )
  }
  try {
    const result = await simulateScenario(body)
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
