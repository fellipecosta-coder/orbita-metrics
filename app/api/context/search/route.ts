// POST /api/context/search — Camada 2 PRD: busca em business_context_docs.
//
// Body: { query, type?, domain?, related_metric?, limit? }

import { NextResponse } from "next/server"
import { searchContext } from "@/lib/context/search"
import { getAuthUser } from "@/lib/auth/server"
import type { ContextSearchRequest } from "@/lib/context/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  let body: ContextSearchRequest
  try {
    body = (await req.json()) as ContextSearchRequest
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }
  if (!body.query) {
    return NextResponse.json({ error: "query é obrigatório" }, { status: 400 })
  }
  try {
    const result = await searchContext(body)
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
