// PATCH /api/memory/facts/[id] — atualiza fato (fact, category, pinned)
// DELETE /api/memory/facts/[id] — arquiva fato (soft delete)

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { archiveFact, updateFact, type FactCategory } from "@/lib/memory/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser()
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  }
  const { id } = await ctx.params
  const numId = parseInt(id, 10)
  if (!Number.isFinite(numId)) {
    return NextResponse.json({ error: "id inválido" }, { status: 400 })
  }
  let body: { fact?: string; category?: FactCategory; pinned?: boolean }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }
  try {
    await updateFact(numId, user.email, body)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser()
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  }
  const { id } = await ctx.params
  const numId = parseInt(id, 10)
  if (!Number.isFinite(numId)) {
    return NextResponse.json({ error: "id inválido" }, { status: 400 })
  }
  try {
    await archiveFact(numId, user.email)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 }
    )
  }
}
