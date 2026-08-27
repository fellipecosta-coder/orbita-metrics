// GET /api/sdr_chamadas?from=&to= — telefonia por SDR (tentativas, atendidas).
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { buildSdrChamadas } from "@/lib/demo/payload-misc"

export const runtime = "nodejs"

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const url = new URL(req.url)
  const now = new Date()
  const f = (d: Date) => d.toISOString().slice(0, 10)
  const inicio = new Date(now.getFullYear(), now.getMonth(), 1)
  const from = url.searchParams.get("from") ?? f(inicio)
  const to = url.searchParams.get("to") ?? f(now)
  return NextResponse.json(buildSdrChamadas(from, to))
}
