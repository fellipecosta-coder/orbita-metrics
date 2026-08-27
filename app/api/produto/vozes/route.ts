// GET /api/produto/vozes — comentários abertos da base + síntese.
// Fork de portfólio: a síntese em produção era gerada por LLM; aqui é fixa.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { buildVozes } from "@/lib/demo/payload-cs"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json(buildVozes())
}
