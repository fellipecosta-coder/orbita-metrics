"use client"

/**
 * Eficiencia Operacional (RevOps) — CORES DESTACADAS
 * ───────────────────────────────────────────────────
 * Paleta semantica clara para cada etapa do funil:
 * - Leads: branco (#e4e4e7)
 * - MQL: azul (#3b82f6)
 * - Agendamentos: amarelo (#eab308)
 * - Vendas: verde (#16a34a)
 * - Perda: vermelho (#dc2626)
 * - Tempo: laranja (#f97316)
 */

import { KPICardContextual } from "@/components/comercial/kpi-card-contextual"
import { NegotiationTimeCard } from "@/components/comercial/negotiation-scoring"
import { TrendChart } from "@/components/comercial/trend-chart"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useCounter } from "@/hooks/use-counter"
import type { DashboardData } from "@/lib/types"
import { fmtNum } from "@/lib/format"

// Cores do funil — cada etapa tem identidade visual propria
const FUNNEL_COLORS: Record<string, string> = {
  "Leads": "#e4e4e7",
  "MQL": "#3b82f6",
  "Agendamentos": "#eab308",
  "Vendas": "#16a34a",
}

const SCORING_COLORS: Record<string, string> = {
  "Muito Qualificado": "#16a34a",
  "Qualificado": "#3b82f6",
  "Neutro": "#a1a1aa",
  "Semi Desqualificado": "#dc2626",
}

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-4">
      {children}
    </p>
  )
}

// ── Funil com cores ────────────────────────────────────────────────────

function ColoredFunnel({ data, conversions }: { data: any[]; conversions: any[] }) {
  if (!data.length) return null
  const max = Math.max(...data.map((d: any) => d.value), 1)

  return (
    <Card>
      <CardContent className="p-5">
        <SectionLabel>Funil de Vendas</SectionLabel>
        <div className="space-y-1">
          {data.map((step: any, i: number) => {
            const width = Math.max((step.value / max) * 100, 8)
            const conv = conversions[i - 1]
            const color = FUNNEL_COLORS[step.name] || "#71717a"
            return (
              <div key={step.name}>
                {conv && (
                  <div className="text-center py-1">
                    <span className="text-[11px] font-semibold tabular-nums" style={{ color }}>
                      {conv.rate}%
                    </span>
                    <span className="text-[10px] text-muted-foreground ml-1">
                      {conv.from} → {conv.to}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <span className="w-28 text-[12px] font-medium" style={{ color }}>{step.name}</span>
                  <div className="flex-1 rounded-md h-8 overflow-hidden" style={{ background: `${color}15` }}>
                    <div className="h-full rounded-md flex items-center px-3 transition-all duration-700"
                      style={{ width: `${width}%`, background: `${color}40` }}>
                      <span className="text-[12px] font-bold tabular-nums whitespace-nowrap" style={{ color }}>
                        {step.value.toLocaleString("pt-BR")}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

// ── Tempo medio de fechamento com destaque ─────────────────────────────

function ClosingTimeCard({ data }: { data: any }) {
  const media = useCounter(data.media_dias)
  const mediana = useCounter(data.mediana_dias)

  return (
    <Card>
      <CardContent className="p-5">
        <SectionLabel>Tempo Medio de Fechamento</SectionLabel>
        <div className="flex gap-6 mb-5">
          <div className="flex-1 text-center p-4 rounded-lg" style={{ background: "#f9731615" }}>
            <p className="text-4xl font-bold font-heading tabular-nums" style={{ color: "#f97316" }}>
              {media}
            </p>
            <p className="text-[10px] uppercase text-muted-foreground mt-1">Media (dias)</p>
          </div>
          <div className="flex-1 text-center p-4 rounded-lg" style={{ background: "#f9731610" }}>
            <p className="text-4xl font-bold font-heading tabular-nums" style={{ color: "#f97316" }}>
              {mediana}
            </p>
            <p className="text-[10px] uppercase text-muted-foreground mt-1">Mediana (dias)</p>
          </div>
        </div>
        {data.buckets.length > 0 && (
          <div className="space-y-2">
            {data.buckets.map((b: any, i: number) => {
              const maxPct = Math.max(...data.buckets.map((x: any) => x.pct), 1)
              // Gradiente: rapido=verde, lento=vermelho
              const colors = ["#16a34a", "#3b82f6", "#eab308", "#f97316", "#dc2626"]
              const color = colors[i] || "#71717a"
              return (
                <div key={b.range}>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[12px] font-medium" style={{ color }}>{b.range}</span>
                    <span className="text-[12px] tabular-nums" style={{ color }}>
                      {b.count} ({b.pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 bg-secondary rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${(b.pct / maxPct) * 100}%`, background: color }} />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ── Lead Scoring com cores semanticas ──────────────────────────────────

function LeadScoringBars({ data }: { data: { label: string; value: number }[] }) {
  if (!data.length) return null
  const total = data.reduce((s, d) => s + d.value, 0)
  const sorted = [...data].sort((a, b) => b.value - a.value)

  return (
    <Card>
      <CardContent className="p-5">
        <SectionLabel>Qualificacao de Leads</SectionLabel>
        <div className="space-y-3">
          {sorted.map((d) => {
            const pct = total > 0 ? Math.round((d.value / total) * 100) : 0
            const color = SCORING_COLORS[d.label] || "#71717a"
            return (
              <div key={d.label}>
                <div className="flex justify-between mb-1">
                  <span className="text-[13px] font-medium" style={{ color }}>{d.label}</span>
                  <span className="text-[13px] tabular-nums" style={{ color }}>
                    {d.value} ({pct}%)
                  </span>
                </div>
                <div className="h-5 bg-secondary rounded overflow-hidden">
                  <div className="h-full rounded transition-all duration-500"
                    style={{ width: `${pct}%`, background: `${color}50` }} />
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

// ── Main ───────────────────────────────────────────────────────────────

export function ViewRevOps({ data }: { data: DashboardData }) {
  const { kpis, kpi_delta, metas, sparklines } = data
  const sp = {
    leads: (sparklines as any)?.leads_smooth || sparklines?.leads,
    agend: (sparklines as any)?.agendamentos_smooth || sparklines?.agendamentos,
    vendas: (sparklines as any)?.vendas_smooth || sparklines?.vendas,
  }

  return (
    <div className="space-y-6 view-enter">
      <h2 className="text-[12px] font-semibold text-muted-foreground uppercase tracking-[0.15em]">
        Eficiencia de Maquina
      </h2>

      {/* KPIs com cores de identidade */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KPICardContextual label="Leads" value={fmtNum(kpis.total_leads)}
          rawValue={kpis.total_leads} delta={kpi_delta.total_leads}
          pctMeta={metas.pct_leads} sparkline={sp.leads} />
        <KPICardContextual label="MQLs" value={fmtNum(kpis.total_mql)}
          rawValue={kpis.total_mql} delta={kpi_delta.total_mql}
          pctMeta={metas.pct_mqls} />
        <KPICardContextual label="Agendamentos" value={fmtNum(kpis.total_agendamentos)}
          rawValue={kpis.total_agendamentos} delta={kpi_delta.total_agendamentos}
          pctMeta={metas.pct_agendamentos} sparkline={sp.agend} />
        <KPICardContextual label="Vendas" value={fmtNum(kpis.volume_vendas)}
          rawValue={kpis.volume_vendas} delta={kpi_delta.volume_vendas}
          pctMeta={metas.pct_fechamentos} sparkline={sp.vendas} />
      </div>

      {/* Funil + Tempo de Fechamento */}
      <div className="grid md:grid-cols-2 gap-4">
        <ColoredFunnel data={data.funnel} conversions={data.funnel_conversions} />
        <ClosingTimeCard data={data.negotiation_time} />
      </div>

      {/* Lead Scoring */}
      <LeadScoringBars data={data.lead_scoring} />

      {/* Comparecimento + Motivos de Perda */}
      <div className="grid md:grid-cols-2 gap-4">
        <AttendanceCard data={(data as any).attendance} />
        <LossReasonsCard data={(data as any).loss_reasons} />
      </div>

      <TrendChart data={data.daily_trend} />
    </div>
  )
}

// ── Attendance (unchanged logic, better colors) ────────────────────────

function AttendanceCard({ data }: { data: any }) {
  if (!data?.available) return (
    <Card><CardContent className="p-5">
      <SectionLabel>Comparecimento</SectionLabel>
      <p className="text-[12px] text-muted-foreground">Sem dados no periodo</p>
    </CardContent></Card>
  )

  const STATUS_COLORS: Record<string, string> = {
    "Compareceu": "#16a34a",
    "Não Compareceu": "#dc2626",
    "Agendado": "#3b82f6",
    "Perdido": "#f97316",
  }

  return (
    <Card>
      <CardContent className="p-5">
        <SectionLabel>{`Comparecimento · ${data.total} calls · ${data.taxa_comparecimento}% taxa`}</SectionLabel>
        <div className="space-y-2">
          {data.breakdown.map((b: any) => {
            const color = STATUS_COLORS[b.status] || "#71717a"
            return (
              <div key={b.status}>
                <div className="flex justify-between mb-1">
                  <span className="text-[12px] font-medium" style={{ color }}>{b.status}</span>
                  <span className="text-[12px] tabular-nums" style={{ color }}>{b.count} ({b.pct}%)</span>
                </div>
                <div className="h-2 bg-secondary rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${b.pct}%`, background: color }} />
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function LossReasonsCard({ data }: { data: any }) {
  if (!data?.available) return (
    <Card><CardContent className="p-5">
      <SectionLabel>Motivos de Perda</SectionLabel>
      <p className="text-[12px] text-muted-foreground">Sem dados no periodo</p>
    </CardContent></Card>
  )

  const max = data.reasons[0]?.count || 1
  return (
    <Card>
      <CardContent className="p-5">
        <SectionLabel>{`Motivos de Perda · ${data.total} leads`}</SectionLabel>
        <div className="space-y-2">
          {data.reasons.slice(0, 6).map((r: any, i: number) => {
            // Gradiente de intensidade: top motivo mais escuro
            const opacity = 1 - (i * 0.12)
            return (
              <div key={r.reason}>
                <div className="flex justify-between mb-1">
                  <span className="text-[12px] truncate max-w-[200px]">{r.reason}</span>
                  <span className="text-[12px] tabular-nums ml-2" style={{ color: `rgba(220, 38, 38, ${opacity})` }}>
                    {r.count} ({r.pct}%)
                  </span>
                </div>
                <div className="h-2 bg-secondary rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${(r.count / max) * 100}%`, background: `rgba(220, 38, 38, ${opacity * 0.6})` }} />
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
