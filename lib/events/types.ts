// Tipos pra Camada 3 PRD — Eventos de negócio (timeline causal).

export type EventoTipo =
  | "campanha"
  | "contratacao"
  | "demissao"
  | "preco"
  | "produto"
  | "sistema"
  | "externo"
  | "reorg"
  | "meta_change"

export type EventoDominio =
  | "vendas"
  | "marketing"
  | "financeiro"
  | "operacoes"
  | "rh"
  | "tecnologia"
  | "geral"

export interface EventsQueryRequest {
  start_date: string                  // YYYY-MM-DD (obrigatório)
  end_date: string                    // YYYY-MM-DD (obrigatório)
  metric?: string                     // filtra por metricas_afetadas @> [metric]
  dominio?: EventoDominio
  tipo?: EventoTipo
  limit?: number                      // default 50
}

export interface Evento {
  id: number
  data_inicio: string
  data_fim: string | null
  tipo: EventoTipo
  dominio: EventoDominio
  titulo: string
  descricao: string | null
  impacto_esperado: Record<string, string> | null
  metricas_afetadas: string[]
  pessoas_envolvidas: string[] | null
  fonte: string | null
  link_externo: string | null
}

export interface EventsQueryResponse {
  events: Evento[]
  total: number
  period: { start: string; end: string }
}
