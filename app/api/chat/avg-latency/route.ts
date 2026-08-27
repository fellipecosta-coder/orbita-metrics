// GET /api/chat/avg-latency
// Retorna o tempo médio das últimas N respostas do chat (em segundos),
// pra UI mostrar "tempo médio: ~Xs" enquanto o user espera.

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { createClient } from "@supabase/supabase-js"

export const dynamic = "force-dynamic"

// Cache de 30s em memória — endpoint é chamado a cada send do chat.
let cached: { value: { avgMs: number; sampleSize: number }; expires: number } | null = null

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  // Cache em memória pra reduzir round-trips
  if (cached && cached.expires > Date.now()) {
    return NextResponse.json(cached.value)
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return NextResponse.json({ avgMs: 0, sampleSize: 0 })
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } })

  // Média das últimas 20 respostas, descartando outliers (>60s).
  const { data, error } = await supabase
    .from("query_telemetry")
    .select("total_duration_ms")
    .lte("total_duration_ms", 60_000)
    .gte("total_duration_ms", 500)
    .order("created_at", { ascending: false })
    .limit(20)

  if (error || !data || data.length === 0) {
    return NextResponse.json({ avgMs: 0, sampleSize: 0 })
  }

  const sum = data.reduce((acc, r) => acc + (r.total_duration_ms ?? 0), 0)
  const avgMs = Math.round(sum / data.length)

  const value = { avgMs, sampleSize: data.length }
  cached = { value, expires: Date.now() + 30_000 }
  return NextResponse.json(value)
}
