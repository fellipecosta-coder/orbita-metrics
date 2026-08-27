// GET /api/cron/daily-briefing — Gera briefing diário (Camada 5 PRD).
//
// Chamado pelo Vercel Cron às 06:00 BRT (09:00 UTC). A Vercel injeta
// `Authorization: Bearer <CRON_SECRET>` automaticamente quando a secret existe.
//
// Disparo manual NÃO usa este endpoint — usa POST /api/admin/briefings/generate
// (auth por sessão admin), pra não depender da secret no browser.

import { NextResponse } from "next/server"
import { generateBriefing } from "@/lib/briefing/generate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization")
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const { searchParams } = new URL(req.url)
  const targetDate = searchParams.get("data") ?? undefined

  const result = await generateBriefing(targetDate)
  return NextResponse.json(result, { status: result.success ? 200 : 500 })
}
