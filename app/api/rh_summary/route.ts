// GET /api/rh_summary — card de RH no /hub.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { buildRHSummary } from "@/lib/demo/payload-summaries"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json(buildRHSummary())
}
