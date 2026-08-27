// GET /api/produto/carteira — aba de CS.
// Fork de portfólio: carteira sintética derivada do histórico de vendas novas.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { buildCarteira } from "@/lib/demo/payload-cs"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const guardia = new URL(req.url).searchParams.get("guardia")
  return NextResponse.json(buildCarteira(guardia))
}
