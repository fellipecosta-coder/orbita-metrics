// /api/intelligence_data — STUB temporário (upstream v2 desativado).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { stubUnavailable } from "@/lib/dashboard-v2-stub"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return stubUnavailable("intelligence_data")
}
