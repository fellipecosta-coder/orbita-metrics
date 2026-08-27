// GET    /api/conversations/[id] → carrega conversa + mensagens
// PATCH  /api/conversations/[id] → rename {title}
// DELETE /api/conversations/[id] → arquiva

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import {
  getConversation,
  renameConversation,
  archiveConversation,
} from "@/lib/conversations/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const { id } = await ctx.params
  try {
    const data = await getConversation(id, user.email)
    if (!data) return NextResponse.json({ error: "Conversa não encontrada" }, { status: 404 })
    return NextResponse.json(data)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 }
    )
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const { id } = await ctx.params
  try {
    const body = (await req.json()) as { title?: string }
    if (!body.title) {
      return NextResponse.json({ error: "title obrigatório" }, { status: 400 })
    }
    await renameConversation(id, user.email, body.title)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 }
    )
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const { id } = await ctx.params
  try {
    await archiveConversation(id, user.email)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 }
    )
  }
}
