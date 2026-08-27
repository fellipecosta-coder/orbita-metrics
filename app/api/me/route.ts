// GET /api/me — info do user logado (pra UI render greeting + role badge).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const user = await getAuthUser()
  if (!user) {
    return NextResponse.json({ authenticated: false }, { status: 401 })
  }
  return NextResponse.json({
    authenticated: true,
    user: {
      id: user.id,
      email: user.email,
      nome: user.nome,
      apelido: user.apelido,
      role: user.role,
    },
  })
}
