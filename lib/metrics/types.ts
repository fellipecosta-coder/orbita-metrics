// Tipos para a Camada 1 PRD — Semântica de Métricas
// Reflete o schema em /contexto/metricas/_schema.json

export type IndicatorType = "leading" | "lagging"
export type DiscussionCadence = "diario" | "semanal" | "mensal" | "trimestral"
export type UpdateCadence = "realtime" | "hourly" | "daily" | "weekly"
export type MetricUnit = "BRL" | "percentage" | "count" | "ratio" | "days"
export type Comparison = "greater_or_equal" | "less_or_equal" | "equal"

export interface MetricDimension {
  name: string
  column: string
}

export interface MetricGoal {
  metric?: string
  field?: string
  comparison?: Comparison
}

export interface CommonCause {
  cause: string
  investigate_metric?: string
  investigate_dimension?: string
  investigate_source?: string
  typical_signature?: string
}

export interface MetricDefinition {
  metric: string
  display_name: string
  description: string
  sql_template: string
  date_field: string
  source_tables: string[]
  dimensions: MetricDimension[]
  default_filters: string[]
  unit: MetricUnit
  format?: string
  goal?: MetricGoal | null
  indicator_type: IndicatorType
  discussion_cadence: DiscussionCadence[]
  north_star_contribution: number
  owner: string
  update_cadence: UpdateCadence
  critical: boolean
  related_metrics: string[]
  common_causes_of_drop?: CommonCause[]
  common_causes_of_spike?: CommonCause[]
  supported_periods: string[]
  forecast_enabled?: boolean
}

// Períodos suportados pelo motor (sempre relativos a "hoje BRT")
export type PeriodKey =
  // ── Diário ──────────────────────────────────
  | "today"
  | "yesterday"
  // ── Semanal ─────────────────────────────────
  | "this_week"       // Seg até hoje (semana corrente)
  | "last_week"       // Seg–Dom da semana passada (calendário)
  | "last_7_days"     // Últimos 7 dias rolling
  | "last_14_days"
  // ── Mensal ──────────────────────────────────
  | "this_month"      // 1° do mês até hoje
  | "mtd"             // alias de this_month
  | "last_month"      // Mês anterior completo (1°–último dia)
  | "last_30_days"    // Últimos 30 dias rolling
  // ── Trimestral ──────────────────────────────
  | "this_quarter"
  | "qtd"
  | "last_quarter"    // Trimestre anterior completo
  // ── Anual ───────────────────────────────────
  | "ytd"
  // ── Custom ──────────────────────────────────
  | "custom"

/** Período-padrão do projeto: toda view abre filtrada no mês corrente até hoje (MTD). */
export const DEFAULT_PERIOD: PeriodKey = "mtd"

export type ComparisonMode = "previous_period" | "previous_year" | "none"

export interface DimensionFilter {
  field: string                           // nome da dimensão (validado contra `dimensions`)
  op: "=" | "!=" | "in" | "not_in" | ">" | ">=" | "<" | "<="
  values: (string | number)[] | string | number
}

export interface MetricsQueryRequest {
  metric: string
  period: PeriodKey
  start_date?: string                     // YYYY-MM-DD (obrigatório se period=custom)
  end_date?: string
  dimensions?: string[]                   // breakdown — quebra por estas dimensões
  filters?: DimensionFilter[]             // filtros adicionais
  comparison?: ComparisonMode
}

export interface MetricBreakdown {
  [dimension: string]: string | number | null
}

export interface MetricsQueryResponse {
  metric: string
  display_name: string
  unit: MetricUnit
  period: { start: string; end: string }
  total: number
  breakdown?: MetricBreakdown[]
  comparison?: {
    previous_period?: { start: string; end: string; total: number }
    delta_absolute?: number
    delta_pct?: number
  }
  goal?: {
    value: number
    vs_goal_pct: number
  }
  query_metadata: {
    execution_ms: number
    rows_scanned?: number
  }
}

export interface MetricListItem {
  metric: string
  display_name: string
  description: string
  unit: MetricUnit
  indicator_type: IndicatorType
  short_description: string                // primeira linha de `description`
}
