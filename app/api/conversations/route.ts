// GET /api/conversations — histórico do chat.
// Fork de portfólio: a demo não persiste conversas (não há banco), então
// devolve uma lista vazia e o chat sempre começa limpo.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json({ conversations: [] })
}

export async function POST() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json({ id: `demo-${Date.now()}`, title: "Nova conversa" })
}
