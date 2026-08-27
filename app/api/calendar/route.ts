// GET /api/calendar
// Contexto de calendário canônico — sem DB, puro cálculo server-side em BRT.
// Retorna posição real no mês, dias úteis, feriados e métricas de ritmo.
// Cache de 60s no edge (não muda mais rápido que isso).

import { NextResponse } from "next/server"
import { getCalendarContext } from "@/lib/calendar"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const ctx = getCalendarContext()
  return NextResponse.json(ctx, {
    headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" },
  })
}
