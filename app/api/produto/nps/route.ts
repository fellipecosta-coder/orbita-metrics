// GET /api/produto/nps — NPS da base.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { buildNps } from "@/lib/demo/payload-cs"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json(buildNps())
}
