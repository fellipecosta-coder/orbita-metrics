// POST /api/reports/send  body: { week?: "this"|"last", note?: string }
// Posta o relatório semanal no canal do time (Slack). Reusa o agregador
// /api/reports/weekly (fonte-da-verdade) + lib/notifications/slack.
//
// Webhook: SLACK_REPORTS_WEBHOOK_URL (canal do time); fallback SLACK_ALERTS_WEBHOOK_URL.

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { postSlackMessage, buildWeeklyReportMessage } from "@/lib/notifications/slack"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  let week: "this" | "last" = "this"
  let note = ""
  try {
    const body = await req.json().catch(() => ({}))
    if (body?.week === "last") week = "last"
    if (typeof body?.note === "string") note = body.note.slice(0, 500)
  } catch { /* corpo opcional */ }

  const origin = new URL(req.url).origin
  const cookie = req.headers.get("cookie") ?? ""

  // 1) Busca o relatório (mesma fonte da tela — consistência garantida).
  const data = await fetch(`${origin}/api/reports/weekly?week=${week}`, {
    headers: cookie ? { cookie } : {}, cache: "no-store",
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!data || data.error) {
    return NextResponse.json({ error: "Falha ao montar o relatório" }, { status: 502 })
  }

  // 2) Monta a mensagem + nota opcional do remetente.
  const { text, blocks } = buildWeeklyReportMessage(data)
  if (note) blocks.splice(1, 0, { type: "section", text: { type: "mrkdwn", text: `📝 _${note}_` } })

  // 3) Posta no canal do time (fallback p/ webhook de alertas).
  const webhook = process.env.SLACK_REPORTS_WEBHOOK_URL || process.env.SLACK_ALERTS_WEBHOOK_URL
  if (!webhook) {
    return NextResponse.json({ error: "Webhook do Slack não configurado (SLACK_REPORTS_WEBHOOK_URL)" }, { status: 503 })
  }
  const posted = await postSlackMessage(text, blocks, webhook)
  if (!posted) return NextResponse.json({ error: "Slack recusou o post" }, { status: 502 })

  return NextResponse.json({ ok: true, posted: true, week, periodo: data.periodo ?? null })
}
