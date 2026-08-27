// POST /api/events/create — registra evento de negócio a partir do chat
// Chamado internamente pela tool create_event do Claude.
// Requer header Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY> (server-side only).

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import type { EventoTipo, EventoDominio } from "@/lib/events/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const TIPOS_VALIDOS: EventoTipo[] = [
  "campanha", "contratacao", "demissao", "preco",
  "produto", "sistema", "externo", "reorg", "meta_change",
]
const DOMINIOS_VALIDOS: EventoDominio[] = [
  "vendas", "marketing", "financeiro", "operacoes",
  "rh", "tecnologia", "geral",
]

export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return NextResponse.json({ error: "Supabase não configurado" }, { status: 500 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }

  const { tipo, dominio, titulo, data_inicio, data_fim, descricao, metricas_afetadas, impacto_esperado, criado_por } = body

  if (!tipo || !dominio || !titulo || !data_inicio) {
    return NextResponse.json(
      { error: "Campos obrigatórios: tipo, dominio, titulo, data_inicio" },
      { status: 400 }
    )
  }
  if (!TIPOS_VALIDOS.includes(tipo as EventoTipo)) {
    return NextResponse.json(
      { error: `tipo inválido. Permitidos: ${TIPOS_VALIDOS.join(", ")}` },
      { status: 400 }
    )
  }
  if (!DOMINIOS_VALIDOS.includes(dominio as EventoDominio)) {
    return NextResponse.json(
      { error: `dominio inválido. Permitidos: ${DOMINIOS_VALIDOS.join(", ")}` },
      { status: 400 }
    )
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data_inicio as string)) {
    return NextResponse.json({ error: "data_inicio deve ser YYYY-MM-DD" }, { status: 400 })
  }
  if (data_fim && !/^\d{4}-\d{2}-\d{2}$/.test(data_fim as string)) {
    return NextResponse.json({ error: "data_fim deve ser YYYY-MM-DD" }, { status: 400 })
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const { data, error } = await supabase
    .from("eventos_negocio")
    .insert({
      tipo,
      dominio,
      titulo,
      data_inicio,
      data_fim: data_fim ?? null,
      descricao: descricao ?? null,
      metricas_afetadas: metricas_afetadas ?? [],
      impacto_esperado: impacto_esperado ?? null,
      fonte: "chat",
      criado_por: criado_por ?? "claude",
    })
    .select("id, titulo, tipo, dominio, data_inicio")
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ success: true, evento: data }, { status: 201 })
}
