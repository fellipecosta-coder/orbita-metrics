// Tipos do payload /marketing + primitivos de UI compartilhados pelas abas.
// O design segue o protótipo CFO (model-marketing.jsx), portado para
// Tailwind + tokens do app. Campos novos são opcionais: o fallback Next pode
// devolver um payload mais enxuto, e os componentes degradam com "—".

import { TrendingUp, TrendingDown } from "lucide-react"
import { MESES_PT_ABREV } from "@/lib/format"

export interface MarketingKpis {
  spend: number
  spend_delta_pct: number | null
  leads_pagos: number
  leads_total: number
  leads_delta_pct: number | null
  cpl: number | null
  cpl_total?: number | null
  ctr: number | null
  cpa: number | null
  cac?: number | null
  roas: number | null
  ticket_medio?: number | null
  tx_leads_mql?: number | null
  tx_leads_ag?: number | null
  tx_venda_ag?: number | null
  vendas_atribuidas: number
  faturamento_periodo?: number
  receita_periodo: number
}

export interface MonthlyLeads {
  mes: string // "YYYY-MM"
  pago: number
  organico: number
  total: number
  spend: number
}

export interface Channel {
  canal: string
  spend: number
  leads: number
  cpl: number | null
  ctr: number | null
  impressoes: number
  cliques: number
  roas: number | null
}

export interface LeadQuality {
  source: string
  vol: number
  mqls: number
  mql_rate: number | null
  share: number
  quality: "alto" | "medio" | "baixo" | "indef"
}

export interface Segment {
  produto: string
  qtd: number
  montante: number
  receita: number
  ticket: number | null
  share: number
}

export interface Campaign {
  nome: string
  canal?: string
  spend: number
  leads: number
  cpl: number | null
}

export interface MarketingData {
  period: { start: string; end: string }
  previous_period: { start: string; end: string }
  kpis: MarketingKpis
  daily: Array<{ dia: string; spend: number; leads: number }>
  top_campaigns: Campaign[]
  sources: Array<{ source: string; qtd: number }>
  funil: { total_leads: number; mqls: number; agendamentos: number; vendas: number }
  monthly_leads?: MonthlyLeads[]
  channels?: Channel[]
  lead_quality?: LeadQuality[]
  segments?: Segment[]
  deltas?: { tx_leads_mql_pp: number | null; vendas_pp: number | null }
}

// ── format ───────────────────────────────────────────────────────────────
export function fmtBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
}
export function fmtBRLcompact(v: number | null | undefined) {
  if (v === null || v === undefined) return "—"
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${Math.round(v / 1_000)}k`
  return `R$ ${v.toFixed(0)}`
}
export function fmtPct(v: number | null | undefined, d = 1) {
  if (v === null || v === undefined) return "—"
  return `${(v * 100).toFixed(d).replace(".", ",")}%`
}
export function fmtNum(v: number | null | undefined) {
  if (v === null || v === undefined) return "—"
  return Math.round(v).toLocaleString("pt-BR")
}
export function fmtMes(mes: string) {
  const idx = parseInt(mes.slice(5, 7), 10) - 1
  return idx >= 0 && idx < 12 ? MESES_PT_ABREV[idx] : mes
}

// ── primitivos de UI ──────────────────────────────────────────────────────
export function Card({
  children,
  className = "",
  style,
}: {
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <div
      className={`rounded-2xl border border-white/[0.07] ${className}`}
      style={{ background: "rgba(255,255,255,.022)", ...(style || {}) }}
    >
      {children}
    </div>
  )
}

export function SL({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={`text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500 ${className}`}>
      {children}
    </p>
  )
}

export function Delta({
  pct,
  invert,
  suffix = " vs anterior",
}: {
  pct: number | null
  invert?: boolean
  suffix?: string
}) {
  if (pct === null) return <span className="text-[11px] text-zinc-600">—</span>
  const isUp = pct > 0.0001
  const good = invert ? !isUp : isUp
  const color = Math.abs(pct) < 0.0001 ? "text-zinc-500" : good ? "text-emerald-300" : "text-rose-300"
  const Icon = pct >= 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] tabular-nums ${color}`}>
      <Icon className="h-2.5 w-2.5" />
      {pct > 0 ? "+" : ""}
      {(pct * 100).toFixed(1).replace(".", ",")}%{suffix}
    </span>
  )
}

// Cor de qualidade (banda do protótipo).
export const QUALITY_COLOR: Record<string, string> = {
  alto: "text-emerald-400",
  medio: "text-amber-400",
  baixo: "text-rose-400",
  indef: "text-zinc-500",
}
export const QUALITY_LABEL: Record<string, string> = {
  alto: "Alta qualidade",
  medio: "Qualidade média",
  baixo: "Baixa qualidade",
  indef: "—",
}

// Barra horizontal (rail) reutilizável. `color` (inline) tem prioridade sobre
// `className` quando a cor é dinâmica (ex.: cor por segmento).
export function Rail({
  pct,
  className = "bg-white/20",
  color,
  h = 5,
}: {
  pct: number
  className?: string
  color?: string
  h?: number
}) {
  return (
    <div className="overflow-hidden rounded-full bg-white/[0.06]" style={{ height: h }}>
      <div
        className={`h-full rounded-full ${color ? "" : className}`}
        style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, background: color }}
      />
    </div>
  )
}
