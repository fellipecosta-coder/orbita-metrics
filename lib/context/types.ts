// Tipos pra Camada 2 PRD — Busca em contexto de negócio (markdowns indexados).

export type ContextDocType =
  | "glossario"
  | "okr"
  | "playbook"
  | "dominio"
  | "decisao"
  | "pessoas"
  | "reuniao"
  | "onboarding"

export interface ContextSearchRequest {
  query: string
  type?: ContextDocType
  domain?: string
  related_metric?: string
  related_person?: string           // filtra reuniões em que essa pessoa aparece
  meeting_type?: string             // ex: abertura_sprint, comite_comercial
  date_from?: string                // YYYY-MM-DD — reuniões a partir dessa data
  date_to?: string
  limit?: number                    // default 5, max 20
}

export interface ContextSearchHit {
  path: string
  title: string
  type: ContextDocType
  domain: string | null
  related_metrics: string[]
  tags: string[]
  excerpt: string                    // headline da busca FTS, ~200 chars
  content: string                    // corpo completo
  relevance_score: number            // ts_rank (0..1+)
  updated_at: string | null
  // Campos exclusivos de reunião/onboarding (NULL em outros types)
  meeting_type?: string | null
  meeting_date?: string | null
  participants?: string[] | null
  related_people?: string[] | null
}

export interface ContextSearchResponse {
  results: ContextSearchHit[]
  total: number
  query: string
}
