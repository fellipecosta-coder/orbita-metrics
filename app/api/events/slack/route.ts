// POST /api/events/slack — Slash command /evento (PRD §7.4)
//
// Recebe webhook do Slack quando um usuário digita:
//   /evento campanha #marketing "Black April" 2026-04-15 a 2026-04-28
//     receita_vendas_novas,agendamentos_por_sdr
//     Desconto 20% em Plano A para novos clientes
//
// Parsing:
//   - linha 1: <tipo> #<dominio> "<titulo>" <data_inicio> [a <data_fim>]
//   - linha 2 (opcional): lista de métricas afetadas (vírgula)
//   - linhas 3+ (opcional): descrição livre
//
// Auth: Slack signing secret (validação do header X-Slack-Signature)

import { NextResponse } from "next/server"
import crypto from "node:crypto"
import { createClient } from "@supabase/supabase-js"
import type { EventoTipo, EventoDominio } from "@/lib/events/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const TIPOS_VALIDOS: EventoTipo[] = [
  "campanha",
  "contratacao",
  "demissao",
  "preco",
  "produto",
  "sistema",
  "externo",
  "reorg",
  "meta_change",
]
const DOMINIOS_VALIDOS: EventoDominio[] = [
  "vendas",
  "marketing",
  "financeiro",
  "operacoes",
  "rh",
  "tecnologia",
  "geral",
]

interface ParsedEvent {
  tipo: EventoTipo
  dominio: EventoDominio
  titulo: string
  descricao: string | null
  data_inicio: string
  data_fim: string | null
  metricas_afetadas: string[]
}

function parseSlashCommand(text: string): ParsedEvent | { error: string } {
  // Tokenização simples preservando string entre aspas
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return { error: "Comando vazio" }

  const header = lines[0]
  // Regex: tipo #dominio "titulo" YYYY-MM-DD [a YYYY-MM-DD]
  const m = header.match(
    /^(\w+)\s+#(\w+)\s+"([^"]+)"\s+(\d{4}-\d{2}-\d{2})(?:\s+a\s+(\d{4}-\d{2}-\d{2}))?$/
  )
  if (!m) {
    return {
      error:
        'Formato: /evento <tipo> #<dominio> "<título>" YYYY-MM-DD [a YYYY-MM-DD]',
    }
  }
  const [, tipo, dominio, titulo, data_inicio, data_fim] = m
  if (!TIPOS_VALIDOS.includes(tipo as EventoTipo)) {
    return { error: `tipo inválido. Permitidos: ${TIPOS_VALIDOS.join(", ")}` }
  }
  if (!DOMINIOS_VALIDOS.includes(dominio as EventoDominio)) {
    return { error: `dominio inválido. Permitidos: ${DOMINIOS_VALIDOS.join(", ")}` }
  }

  // Linha 2 (opcional) — métricas afetadas, separadas por vírgula
  let metricas: string[] = []
  let descricaoStart = 1
  if (lines.length > 1 && /^[a-z_,\s]+$/i.test(lines[1])) {
    metricas = lines[1].split(",").map((m) => m.trim()).filter(Boolean)
    descricaoStart = 2
  }

  const descricao = lines.slice(descricaoStart).join(" ").trim() || null

  return {
    tipo: tipo as EventoTipo,
    dominio: dominio as EventoDominio,
    titulo,
    descricao,
    data_inicio,
    data_fim: data_fim ?? null,
    metricas_afetadas: metricas,
  }
}

function verifySlackSignature(
  body: string,
  timestamp: string | null,
  signature: string | null
): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET
  if (!secret) {
    // dev: pula validação
    return true
  }
  if (!timestamp || !signature) return false
  // Slack: signing base = "v0:" + timestamp + ":" + body
  const base = `v0:${timestamp}:${body}`
  const hmac = crypto.createHmac("sha256", secret).update(base).digest("hex")
  const expected = `v0=${hmac}`
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected),
      Buffer.from(signature)
    )
  } catch {
    return false
  }
}

export async function POST(req: Request) {
  const rawBody = await req.text()
  const timestamp = req.headers.get("x-slack-request-timestamp")
  const signature = req.headers.get("x-slack-signature")

  if (!verifySlackSignature(rawBody, timestamp, signature)) {
    return new NextResponse("Invalid signature", { status: 401 })
  }

  // Slack envia form-urlencoded
  const params = new URLSearchParams(rawBody)
  const text = params.get("text") ?? ""
  const userId = params.get("user_id") ?? "unknown"
  const userName = params.get("user_name") ?? "unknown"
  const channelId = params.get("channel_id") ?? ""

  const parsed = parseSlashCommand(text)
  if ("error" in parsed) {
    return NextResponse.json({
      response_type: "ephemeral",
      text: `❌ ${parsed.error}`,
    })
  }

  // Insert em eventos_negocio
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return NextResponse.json({
      response_type: "ephemeral",
      text: "❌ Supabase não configurado no servidor.",
    })
  }
  const supabase = createClient(url, key, { auth: { persistSession: false } })

  const { data, error } = await supabase
    .from("eventos_negocio")
    .insert({
      ...parsed,
      pessoas_envolvidas: [userName],
      fonte: `slack:slash:${channelId}:user:${userId}`,
      criado_por: userName,
    })
    .select("id")
    .single()

  if (error) {
    return NextResponse.json({
      response_type: "ephemeral",
      text: `❌ Erro: ${error.message}`,
    })
  }

  return NextResponse.json({
    response_type: "in_channel",
    text: `✅ Evento registrado (id ${data?.id ?? "?"}): *${parsed.titulo}* — ${parsed.tipo} #${parsed.dominio} (${parsed.data_inicio}${parsed.data_fim ? ` a ${parsed.data_fim}` : ""})`,
  })
}
