// POST /api/feedback — registra thumbs up/down em query_telemetry.thumbs.
//
// Body: { message_id, thumb, content?: string }

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface FeedbackBody {
  message_id: string
  thumb: "up" | "down"
  content?: string
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function POST(req: Request) {
  let body: FeedbackBody
  try {
    body = (await req.json()) as FeedbackBody
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }
  if (!body.message_id || !body.thumb) {
    return NextResponse.json(
      { error: "message_id e thumb são obrigatórios" },
      { status: 400 }
    )
  }

  // Auth opcional — feedback aceito mesmo anônimo (rate-limit fica pro proxy
  // de gateway). Quando logado, persiste user_id real pra correlacionar quality.
  const user = await getAuthUser()
  const userId = user?.email ?? "anonymous"

  const supabase = getSupabaseAdmin()
  if (!supabase) {
    return NextResponse.json({ ok: true, persisted: false })
  }

  try {
    const { error } = await supabase.from("query_telemetry").insert({
      user_id: userId,
      conversation_id: crypto.randomUUID(),
      question: "(feedback standalone)",
      response_text: body.content?.slice(0, 500) ?? null,
      thumbs: { value: body.thumb, message_id: body.message_id },
    })
    if (error) {
      console.warn("[/api/feedback] erro insert:", error.message)
      return NextResponse.json({ ok: true, persisted: false, warning: error.message })
    }
    return NextResponse.json({ ok: true, persisted: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    console.warn("[/api/feedback] catch:", message)
    return NextResponse.json({ ok: true, persisted: false, warning: message })
  }
}
