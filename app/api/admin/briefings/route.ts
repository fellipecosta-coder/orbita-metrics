// GET /api/admin/briefings — histórico de briefings.
// Fork de portfólio: a demo não persiste briefings.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json({ briefings: [] })
}
