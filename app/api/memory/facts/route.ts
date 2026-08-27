// GET /api/memory/facts — memória de longo prazo do chat.
// Fork de portfólio: fatos de exemplo, somente leitura.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"

const FATOS_DEMO = [
  { id: "f1", fact: "O time comercial opera com 4 closers e 7 SDRs.", created_at: "2026-08-01T12:00:00Z" },
  { id: "f2", fact: "A meta mensal do squad é de R$ 2,4M em vendas novas.", created_at: "2026-08-01T12:01:00Z" },
  { id: "f3", fact: "Leads de score A convertem cerca de 4× mais que os de score C.", created_at: "2026-08-02T09:30:00Z" },
]

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json({ facts: FATOS_DEMO })
}

export async function POST() {
  return NextResponse.json({ error: "Somente leitura nesta demo pública." }, { status: 403 })
}
