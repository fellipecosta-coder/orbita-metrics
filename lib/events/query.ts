// Consulta de eventos de negócio com filtros opcionais.

import { createClient } from "@supabase/supabase-js"
import type {
  EventsQueryRequest,
  EventsQueryResponse,
  Evento,
} from "./types"

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function queryEvents(
  req: EventsQueryRequest
): Promise<EventsQueryResponse> {
  if (!req.start_date || !req.end_date) {
    throw new Error("start_date e end_date são obrigatórios")
  }
  const limit = Math.min(req.limit ?? DEFAULT_LIMIT, MAX_LIMIT)
  const supabase = getSupabaseAdmin()

  // Filtro principal: evento sobrepõe a janela
  // (data_inicio <= end_date) AND (data_fim IS NULL OR data_fim >= start_date)
  let q = supabase
    .from("eventos_negocio")
    .select(
      "id, data_inicio, data_fim, tipo, dominio, titulo, descricao, impacto_esperado, metricas_afetadas, pessoas_envolvidas, fonte, link_externo"
    )
    .lte("data_inicio", req.end_date)
    .or(`data_fim.is.null,data_fim.gte.${req.start_date}`)
    .order("data_inicio", { ascending: true })
    .limit(limit)

  if (req.metric) {
    q = q.contains("metricas_afetadas", [req.metric])
  }
  if (req.dominio) {
    q = q.eq("dominio", req.dominio)
  }
  if (req.tipo) {
    q = q.eq("tipo", req.tipo)
  }

  const { data, error } = await q
  if (error) {
    throw new Error(`Supabase: ${error.message}`)
  }

  return {
    events: (data ?? []) as Evento[],
    total: data?.length ?? 0,
    period: { start: req.start_date, end: req.end_date },
  }
}
