"use client"

/**
 * Metas & Forecast — Corrigido conforme feedback CFO
 * ───────────────────────────────────────────────────
 * - Sem truncamento: labels completos
 * - Numeros NUNCA sobrepoe barras (ficam abaixo)
 * - Inteligencia de periodo: se encerrou → "Realizado Final vs Meta"
 * - Se aberto → forecast + ritmo
 * - Tipografia: peso forte nos labels principais
 */

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine,
} from "recharts"
import type { KPIs, Forecast, Metas, MetaDiaria, DailyTrend } from "@/lib/types"
import { fmt } from "@/lib/format"

function ProgressBlock({ label, atual, meta, pct, isOpen }: {
  label: string; atual: string; meta: string; pct: number; isOpen: boolean
}) {
  const color = pct >= 100 ? "bg-signal-success" : pct >= 70 ? "bg-signal-warning" : "bg-signal-danger"
  const textColor = pct >= 100 ? "text-signal-success" : pct >= 70 ? "text-signal-warning" : "text-signal-danger"

  return (
    <div className="py-4 border-b border-border last:border-b-0">
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-sm font-semibold tracking-tight">{label}</span>
        <span className={`text-sm font-bold tabular-nums ${textColor}`}>{pct}%</span>
      </div>
      <div className="h-2.5 bg-secondary rounded-full overflow-hidden mb-2">
        <div className={`h-full rounded-full transition-all duration-700 ${color}`}
          style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <div className="flex justify-between text-[12px] text-muted-foreground tabular-nums">
        <span>{isOpen ? "Atual" : "Realizado Final"}: <b className="text-foreground">{atual}</b></span>
        <span>Meta: {meta}</span>
      </div>
    </div>
  )
}

function ForecastBlock({ label, atual, projecao, meta }: {
  label: string; atual: number; projecao: number; meta: number
}) {
  const onTrack = projecao >= meta
  const fmtVal = (n: number) => n > 1000 ? fmt(n) : String(n)
  const pctAtual = meta > 0 ? Math.min((atual / meta) * 100, 100) : 0
  const pctProj = meta > 0 ? Math.min((projecao / meta) * 100, 120) : 0

  return (
    <div className="py-4 border-b border-border last:border-b-0">
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-sm font-semibold tracking-tight">{label}</span>
        <span className={`text-[12px] font-medium ${onTrack ? "text-signal-success" : "text-signal-warning"}`}>
          Projecao: {fmtVal(projecao)}
        </span>
      </div>
      <div className="relative h-2.5 bg-secondary rounded-full overflow-visible mb-2">
        {/* Projection ghost */}
        <div className="absolute inset-y-0 left-0 rounded-full border border-dashed transition-all duration-700"
          style={{
            width: `${Math.min(pctProj, 100)}%`,
            borderColor: onTrack ? "var(--signal-success)" : "var(--signal-warning)",
          }} />
        {/* Actual */}
        <div className="absolute inset-y-0 left-0 rounded-full bg-foreground/60 transition-all duration-700"
          style={{ width: `${pctAtual}%` }} />
      </div>
      <div className="flex justify-between text-[12px] text-muted-foreground tabular-nums">
        <span>Atual: <b className="text-foreground">{fmtVal(atual)}</b></span>
        <span>Meta: {fmtVal(meta)}</span>
      </div>
    </div>
  )
}

interface Props {
  kpis: KPIs; forecast: Forecast; metas: Metas; meta_diaria: MetaDiaria
  daily_trend: DailyTrend[]; onBack: () => void
}

export function MetasPage({ kpis, forecast, metas, meta_diaria, daily_trend, onBack }: Props) {
  const isOpen = meta_diaria.dias_restantes > 0

  // Cumulative
  let cum = 0
  const dailyTarget = metas.faturamento / (daily_trend.length || 1)
  let idealCum = 0
  const cumData = daily_trend.map(d => {
    cum += d.faturamento
    idealCum += dailyTarget
    return { date: d.date, realizado: Math.round(cum), ideal: Math.round(idealCum) }
  })

  return (
    <main className="max-w-[1080px] mx-auto px-8 py-6">
      <div className="flex items-center gap-4 mb-8">
        <Button variant="outline" size="sm" onClick={onBack}>← Voltar</Button>
        <div>
          <h1 className="text-xl font-bold font-heading tracking-tight">
            {isOpen ? "Metas & Forecast" : "Resultado Final do Periodo"}
          </h1>
          <p className="text-[12px] text-muted-foreground">
            {isOpen
              ? `${meta_diaria.dias_restantes} dias uteis restantes`
              : "Periodo encerrado — exibindo realizado vs meta"
            }
          </p>
        </div>
      </div>

      {/* Progresso vs Meta */}
      <Card className="mb-6">
        <CardHeader className="pb-0">
          <CardTitle className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">
            {isOpen ? "Progresso vs Meta" : "Realizado Final vs Meta"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ProgressBlock label="Leads" atual={String(kpis.total_leads)} meta={String(metas.leads)} pct={metas.pct_leads} isOpen={isOpen} />
          <ProgressBlock label="MQLs" atual={String(kpis.total_mql)} meta={String(metas.mqls)} pct={metas.pct_mqls} isOpen={isOpen} />
          <ProgressBlock label="Agendamentos" atual={String(kpis.total_agendamentos)} meta={String(metas.agendamentos)} pct={metas.pct_agendamentos} isOpen={isOpen} />
          <ProgressBlock label="Receita" atual={fmt(kpis.faturamento)} meta={fmt(metas.faturamento)} pct={metas.pct_faturamento} isOpen={isOpen} />
        </CardContent>
      </Card>

      {/* Forecast — SO se periodo aberto */}
      {isOpen && (
        <Card className="mb-6">
          <CardHeader className="pb-0">
            <CardTitle className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">
              Forecast — Projecao Baseada no Ritmo Atual
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ForecastBlock label="Leads" atual={kpis.total_leads} projecao={forecast.total_leads} meta={metas.leads} />
            <ForecastBlock label="MQLs" atual={kpis.total_mql} projecao={forecast.total_mql} meta={metas.mqls} />
            <ForecastBlock label="Agendamentos" atual={kpis.total_agendamentos} projecao={forecast.total_agendamentos} meta={metas.agendamentos} />
            <ForecastBlock label="Receita" atual={kpis.faturamento} projecao={forecast.faturamento} meta={metas.faturamento} />
          </CardContent>
        </Card>
      )}

      {/* Acumulado vs Meta */}
      <Card className="mb-6">
        <CardHeader className="pb-0">
          <CardTitle className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">
            Faturamento Acumulado vs Ritmo Ideal
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={cumData} margin={{ top: 10, right: 20, bottom: 5, left: 10 }}>
              <defs>
                <linearGradient id="cumFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a1a1aa" stopOpacity={0.15} />
                  <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="date" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} />
              <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickFormatter={fmt} />
              <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--foreground)", fontSize: 12 }}
                formatter={(v: any, name: any) => [fmt(Number(v)), name === "realizado" ? "Realizado" : "Ritmo Ideal"]} />
              <ReferenceLine y={metas.faturamento} stroke="var(--signal-success)" strokeDasharray="6 3" strokeWidth={1}
                label={{ value: `Meta ${fmt(metas.faturamento)}`, fill: "var(--signal-success)", fontSize: 10, position: "insideTopRight" }} />
              <Area type="monotone" dataKey="ideal" stroke="#52525b" strokeDasharray="4 4" strokeWidth={1} fill="none" dot={false} />
              <Area type="monotone" dataKey="realizado" stroke="#a1a1aa" strokeWidth={2} fill="url(#cumFill)" dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Meta diaria — SO se periodo aberto */}
      {isOpen && (
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-[12px] font-semibold text-muted-foreground uppercase tracking-wider">
              Meta Diaria Necessaria
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: "Leads / dia", value: String(meta_diaria.leads) },
                { label: "MQLs / dia", value: String(meta_diaria.mqls) },
                { label: "Agendamentos / dia", value: String(meta_diaria.agendamentos) },
                { label: "Receita / dia", value: fmt(meta_diaria.faturamento) },
              ].map(c => (
                <div key={c.label} className="text-center p-4 bg-secondary rounded-lg">
                  <p className="text-xl font-bold font-heading tabular-nums">{c.value}</p>
                  <p className="text-[11px] text-muted-foreground mt-1">{c.label}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </main>
  )
}
