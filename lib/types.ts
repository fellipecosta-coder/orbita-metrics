// ── Zoho Pipeline Types ───────────────────────────────────────────

export interface PipelineDeal {
  id: string; deal_name: string; stage: string
  created_time: string; modified_time: string; amount: number
  sdr: string; closer: string; owner: string
  score_lead_mkt: string | null; hora_reuniao: string | null
  days_in_stage: number; days_since_created: number
}

export interface StageCount { stage: string; count: number; pct: number }

export interface PipelineOverview {
  available: boolean; period: string; total_deals: number
  stages: StageCount[]
  by_sdr: { name: string; count: number; stages: Record<string, number> }[]
  by_closer: { name: string; count: number; stages: Record<string, number> }[]
  sessions: {
    total: number; compareceu: number; nao_compareceu: number; taxa_comparecimento: number
    upcoming: { deal_name: string; hora_reuniao: string; closer: string; sdr: string }[]
  }
  faturamento_ganho: number
  score_distribution: { score: string; count: number; pct: number }[]
  last_updated: string
}

export interface OpportunityTracker {
  available: boolean; total_pipeline_value: number; count: number
  deals: PipelineDeal[]
  by_closer: { name: string; count: number; total_amount: number }[]
  avg_days_in_negotiation: number; last_updated: string
}

export interface LeadQueue {
  stage: string; count: number; avg_days_waiting: number; deals: PipelineDeal[]
}

export interface LeadStatus {
  available: boolean; total_waiting: number
  queues: LeadQueue[]
  by_sdr: { name: string; total: number; novo_deal: number; pre_qual: number; abordagem: number; conexao: number }[]
  score_distribution: { score: string; count: number; pct: number }[]
  stale_leads: PipelineDeal[]; stale_count: number; last_updated: string
}

// ── Dashboard Types ───────────────────────────────────────────────

export interface KPIs {
  faturamento: number
  cash_collected: number
  pct_recebido: number
  volume_vendas: number
  ticket_medio: number
  total_leads: number
  total_mql: number
  total_agendamentos: number
  taxa_agendamento: number
  taxa_conversao: number
}

export interface KPIDelta {
  faturamento: number | null
  cash_collected: number | null
  volume_vendas: number | null
  total_leads: number | null
  total_mql: number | null
  total_agendamentos: number | null
}

export interface DailyTrend {
  date: string
  leads: number
  agendamentos: number
  vendas: number
  faturamento: number
  cash: number
}

export interface FunnelStep { name: string; value: number }
export interface FunnelConversion { from: string; to: string; rate: number }
export interface LeadScoring { label: string; value: number }

export interface CloserRanking {
  name: string; vendas: number; pct_total: number
  faturamento: number; cash_collected: number; conversao: number
}

export interface SDRRanking {
  name: string; leads: number; agendamentos: number
  taxa_conversao: number
  faturamento_atribuido: number  // receita atribuída via closer — métrica secundária
  meta_agend: number; pct_meta_agend: number
  /** @deprecated use faturamento_atribuido */
  faturamento?: number
}

export interface ProductMix {
  produto: string; vendas: number; faturamento: number; pct_faturamento: number
}

export interface PaymentMethod {
  metodo: string; vendas: number; faturamento: number
  cash_collected: number; pct_recebido: number
}

export interface Forecast {
  faturamento: number; cash_collected: number; volume_vendas: number
  total_leads: number; total_mql: number; total_agendamentos: number
}

export interface Metas {
  faturamento: number; leads: number; mqls: number
  agendamentos: number; fechamentos: number
  pct_faturamento: number; pct_leads: number; pct_mqls: number
  pct_agendamentos: number; pct_fechamentos: number
  ticket_medio_meta?: number
}

export interface MetaDiaria {
  faturamento: number; leads: number; mqls: number
  agendamentos: number; fechamentos: number; dias_restantes: number
}

export interface NegotiationTime {
  media_dias: number; mediana_dias: number
  buckets: { range: string; count: number; pct: number }[]
}

export interface Sparklines {
  faturamento: number[]
  leads: number[]
  agendamentos: number[]
  vendas: number[]
}

// ── Monte Carlo Intelligence Types ────────────────────────────────────

export interface MCPercentiles {
  p10: number; p25: number; p50: number; p75: number; p90: number
}

export interface MCMetric {
  current: number
  meta: number
  pct_meta: number
  prob_hit_meta: number
  percentiles: MCPercentiles
  simulated_mean: number
  simulated_std: number
  risk_level: "baixo" | "moderado" | "alto" | "critico" | "atingido" | "nao_atingido"
  remaining_daily_needed: number
}

export interface WorkflowStage {
  stage: string; key: string; current: number; meta: number; pct_meta: number
}

export interface WorkflowConversion {
  from: string; to: string; rate: number; label: string
}

export interface WeekSummary {
  week: number; label: string; days: number
  leads: number; mqls: number; agendamentos: number
  vendas: number; faturamento: number; perdidos: number
}

export interface Anomaly {
  date: string; metric: string; value: number
  z_score: number; type: "pico" | "queda"; severity: "alto" | "moderado"
}

export interface Correlation {
  pair: string; from: string; to: string
  correlation: number; strength: "forte" | "moderada" | "fraca"
}

export interface IntelligenceData {
  available: boolean
  period: { year: number; month: number }
  business_days: { total: number; elapsed: number; remaining: number }
  simulations: number
  monte_carlo: Record<string, MCMetric>
  health_score: number
  workflow: {
    stages: WorkflowStage[]
    weakest_stage: WorkflowStage | null
    conversions: WorkflowConversion[]
    weakest_conversion: WorkflowConversion | null
  }
  momentum: {
    weeks: WeekSummary[]
    trend: "acelerando" | "desacelerando" | "estavel" | "dados_insuficientes" | "sem_dados"
  }
  anomalies: Anomaly[]
  correlations: Correlation[]
  generated_at: string
}

// ── Funnel Analysis Types ─────────────────────────────────────────────

export interface ScoreStat { count: number; pct: number }

export interface ConversionByScore {
  score: string; leads: number; agendamentos: number; vendas: number
  desqualificados: number; taxa_agendamento: number; taxa_venda: number
  taxa_desqualificacao: number
}

export interface ScoreByStage {
  stages: Record<string, Record<string, ScoreStat>>
  conversion_by_score: ConversionByScore[]
}

export interface SDRProductRow {
  sdr: string; total_vendas: number; total_faturamento: number
  products: { produto: string; vendas: number; faturamento: number; pct_vendas: number }[]
}

export interface GlobalProductMix {
  produto: string; vendas: number; faturamento: number; pct: number; ticket_medio: number
}

export interface ProductBySdr {
  available: boolean; sdrs: SDRProductRow[]; products: string[]; global_mix: GlobalProductMix[]
}

export interface ScoreComparison {
  score: string; vendas: number; desqualificados: number
  pct_vendas: number; pct_desqualificados: number
}

export interface SDRComparison {
  sdr: string; leads: number; vendas: number; faturamento: number
  desqualificados: number; taxa_conversao: number; taxa_desqualificacao: number
}

export interface DQReason { reason: string; count: number; pct: number }

export interface TicketByScore {
  score: string; ticket_medio: number; total_faturamento: number; vendas: number
}

export interface ProfileComparison {
  total_leads: number; total_sales: number; total_disqualified: number
  taxa_conversao_global: number; taxa_desqualificacao_global: number
  score_comparison: ScoreComparison[]; sdr_comparison: SDRComparison[]
  dq_reasons: DQReason[]; ticket_by_score: TicketByScore[]
}

export interface FunnelAnalysisData {
  available: boolean; period_label: string; last_updated: string
  score_by_stage: ScoreByStage
  product_by_sdr: ProductBySdr
  profile_comparison: ProfileComparison
}

// ── Dashboard Types ───────────────────────────────────────────────────

export interface DashboardData {
  kpis: KPIs
  kpi_delta: KPIDelta
  sparklines: Sparklines
  daily_trend: DailyTrend[]
  funnel: FunnelStep[]
  funnel_conversions: FunnelConversion[]
  forecast: Forecast
  metas: Metas
  meta_diaria: MetaDiaria
  negotiation_time: NegotiationTime
  lead_scoring: LeadScoring[]
  closers: CloserRanking[]
  sdrs: SDRRanking[]
  product_mix: ProductMix[]
  payment_methods: PaymentMethod[]
  last_updated: string
  period_label: string
  filters: { sdrs: string[]; closers: string[]; products: string[] }
}

// ── Sector Summary Types ──

export interface ComercialSummary {
  faturamento: number
  cash_collected: number
  volume_vendas: number
  total_leads: number
  total_mql: number
  total_agendamentos: number
  conversion_rate: number
  top_closer: string
  top_sdr: string
  sparklines: { faturamento: number[]; leads: number[]; vendas: number[] }
}

export interface MarketingSummary {
  total_investido: number
  leads_ads: number
  cpl_medio: number
  leads_organico: number
  total_leads: number
  total_mql: number
  mql_rate: number
  sparklines: { investimento: number[]; leads: number[] }
  _delta?: {
    total_investido?: number | null
    leads_ads?: number | null
    cpl_medio?: number | null
    leads_organico?: number | null
    total_leads?: number | null
    total_mql?: number | null
    mql_rate?: number | null
  }
  _compare_label?: string
}

export interface RHSummary {
  ativos: number
  admissoes: number
  demissoes: number
  turnover_rate: number
  enps: number
  meta_enps: number
  time_to_fill_no_prazo: number
  time_to_fill_fora: number
  trend: number[]
}

export interface ProdutoSummary {
  base_ativa: number
  pda_pro: number
  pda_starter: number
  aurora: number
  renovacoes_mes: number
  taxa_renovacao: number | null // taxa real precisa de coorte; null quando indisponível
  ascensoes_mes: number
  // null = não confiável sem churned_at imutável / sem rastreio de LTV (UI mostra "—")
  churn_mes: number | null
  churn_rate: number | null
  retention_rate: number | null
  ltv: number | null
  trend: number[]
  source: string
}

export interface EventosSummary {
  proximo_evento: string
  ingressos_vendidos: number
  capacidade: number
  ocupacao: number
  receita: number
  ticket_medio: number
  eventos_realizados_ytd: number
  receita_ytd: number
  trend: number[]
  source: string
}

export interface HubSummary {
  comercial: ComercialSummary | { error: string }
  marketing: MarketingSummary | { error: string }
  rh: RHSummary | { error: string }
  produto: ProdutoSummary | { error: string }
  eventos: EventosSummary | { error: string }
  timestamp: string
}
