// POST /api/admin/briefings/generate — disparo manual do briefing diário.
//
// Auth: sessão admin (roles admin/director/revops). Diferente do cron endpoint,
// que usa CRON_SECRET — aqui o usuário já está logado, então o browser consegue
// chamar sem precisar da secret.
//
// Query opcional: ?data=YYYY-MM-DD para backfill de uma data específica.

import { NextResponse } from "next/server"
import { requireRoles } from "@/lib/auth/server"
import { generateBriefing } from "@/lib/briefing/generate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function POST(req: Request) {
  const auth = await requireRoles(["admin", "director", "revops"])
  if ("error" in auth) return auth.error

  const { searchParams } = new URL(req.url)
  const targetDate = searchParams.get("data") ?? undefined

  const result = await generateBriefing(targetDate)
  return NextResponse.json(result, { status: result.success ? 200 : 500 })
}
