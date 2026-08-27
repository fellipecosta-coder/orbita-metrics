// Types do módulo Reports — derivados das interfaces do modelo-reports.jsx

export type ReportType = "Semanal" | "Mensal"
export type ReportScope = "Global" | "Comercial"

export interface PeriodItem {
  id: string
  label: string
  range: string
  status: "rascunho" | "enviado"
}

export interface ReportKpi {
  l: string
  v: string
  delta: number | null
  sub: string
  ok: boolean
}

export interface ReportCloser {
  name: string
  faturamento: number
  vendas: number
  pct_meta: number
  diff_ritmo: number
  show_rate?: number
  conversao?: number
}

export interface ReportFunnelStep {
  label: string
  value: number
  conv?: string
}

export interface ReportAlert {
  color: string
  text: string
}

export interface WeeklyData {
  kpis: ReportKpi[]
  closers: ReportCloser[]
  alertas: ReportAlert[]
  proximas: string[]
  show_rate: number
  leads: number
  mql: number
  funil_conv: string
  // ── Escopo geral (relatório completo) — opcionais, aditivos ──
  periodo?: { label: string; start: string; end: string }
  geral?: {
    faturamento: number; delta_pct: number | null
    nova: number; renovacao: number; ascensao: number; ingressos: number
  }
  cs?: {
    renovacoes_n: number; renovacoes_v: number
    ascensoes_n: number; ascensoes_v: number
    closers: ReportCloser[]
  }
  marketing?: { spend: number; leads_pagos: number; cpl: number; mql: number }
  eventos?: { ingressos_ytd: number; receita_ytd: number; ultimo: string }
}

export interface MonthlyData {
  kpis: ReportKpi[]
  closers: ReportCloser[]
  alertas: ReportAlert[]
  recomendacoes: string[]
  mrr?: { new: number; expansion: number; churn: number; contraction: number; net: number }
  canais?: { l: string; fat: number; roas: string; ok: boolean }[]
}

export interface MonthlyComercialData {
  kpis: ReportKpi[]
  closers: ReportCloser[]
  funil: ReportFunnelStep[]
  alertas: ReportAlert[]
  recomendacoes: string[]
}

export interface SendReportPayload {
  to: string
  cc: string
  note: string
  type: ReportType
  scope: ReportScope
  period_label: string
  period_range: string
}
