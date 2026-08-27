"use client"

/**
 * Inteligencia de Dados — refatorado com dados pre-computados
 * ────────────────────────────────────────────────────────────
 * BLOCO 1: Projecao vs Meta (forecast do pipeline, nao LinearRegression)
 * BLOCO 2: Eficiencia do Funil (conversao entre etapas + gargalo)
 * BLOCO 3: Analise de Ticket (distribuicao + tendencia)
 * BLOCO 4: Performance Comparativa (closers lado a lado)
 * BLOCO 5: Custo de Aquisicao (CAC + CPL + ROI)
 * BLOCO 6: Qualidade de Lead (score → conversao)
 */

import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  Cell, AreaChart, Area, ReferenceLine,
} from "recharts"
import type { DashboardData } from "@/lib/types"
import { fmt, fmtNum } from "@/lib/format"

function SL({ children }: { children: string }) {
  return <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-3">{children}</p>
}

function statusColor(pct: number): string {
  if (pct >= 100) return "#16a34a"
  if (pct >= 70) return "#f97316"
  if (pct >= 40) return "#eab308"
  return "#dc2626"
}

// ── Main ───────────────────────────────────────────────────────────────

export function ViewMLInsights({ data }: { data: DashboardData }) {
  const { kpis, metas, forecast, daily_trend, closers, sdrs } = data
  const cac = (data as any).cac || { available: false }
  const lossReasons = (data as any).loss_reasons || { available: false }
  const conversions = data.funnel_conversions || []

  // Calculos derivados
  const metaFat = metas.faturamento
  const forecastFat = forecast?.faturamento || 0
  const gapProjetado = metaFat - forecastFat
  const pctForecast = metaFat > 0 ? Math.round((forecastFat / metaFat) * 100) : 0

  // Ticket stats
  const tickets = closers.map((c: any) => c.vendas > 0 ? Math.round(c.faturamento / c.vendas) : 0).filter((t: number) => t > 0)
  const ticketMin = tickets.length > 0 ? Math.min(...tickets) : 0
  const ticketMax = tickets.length > 0 ? Math.max(...tickets) : 0
  const ticketAvg = tickets.length > 0 ? Math.round(tickets.reduce((a: number, b: number) => a + b, 0) / tickets.length) : 0

  // Faturamento acumulado para grafico
  let cumFat = 0
  const cumData = daily_trend.map(d => {
    cumFat += d.faturamento
    return { date: d.date, acumulado: Math.round(cumFat) }
  })

  // SDR efficiency (leads per agendamento)
  const sdrEfficiency = sdrs
    .filter((s: any) => s.agendamentos > 0 && s.name !== "Sem Negócio")
    .map((s: any) => ({
      name: s.name,
      leads_per_agend: Math.round(s.leads / s.agendamentos * 10) / 10,
      taxa: s.taxa_conversao,
    }))
    .sort((a: any, b: any) => a.leads_per_agend - b.leads_per_agend)

  return (
    <div className="space-y-5 view-enter">

      {/* BLOCO 1: Projecao vs Meta */}
      <Card>
        <CardContent className="p-5">
          <SL>Projecao vs Meta — Baseado no Ritmo Atual</SL>
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="text-center p-3 bg-secondary rounded-lg">
              <p className="text-2xl font-bold font-heading tabular-nums">{fmt(kpis.faturamento)}</p>
              <p className="text-[10px] text-muted-foreground uppercase">Realizado</p>
            </div>
            <div className="text-center p-3 bg-secondary rounded-lg">
              <p className="text-2xl font-bold font-heading tabular-nums" style={{ color: statusColor(pctForecast) }}>
                {fmt(forecastFat)}
              </p>
              <p className="text-[10px] text-muted-foreground uppercase">Projecao Mes</p>
            </div>
            <div className="text-center p-3 bg-secondary rounded-lg">
              <p className="text-2xl font-bold font-heading tabular-nums">{fmt(metaFat)}</p>
              <p className="text-[10px] text-muted-foreground uppercase">Meta</p>
            </div>
          </div>
          <div className="flex justify-between text-[11px] mb-2">
            <span className="tabular-nums" style={{ color: statusColor(pctForecast) }}>
              {pctForecast}% da meta projetada
            </span>
            <span className="tabular-nums" style={{ color: gapProjetado > 0 ? "#dc2626" : "#16a34a" }}>
              Gap: {gapProjetado > 0 ? `-${fmt(gapProjetado)}` : `+${fmt(Math.abs(gapProjetado))}`}
            </span>
          </div>
          <div className="h-2.5 bg-secondary rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all duration-700"
              style={{ width: `${Math.min(pctForecast, 100)}%`, background: statusColor(pctForecast) }} />
          </div>

          {/* Acumulado */}
          <div className="mt-4">
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={cumData} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="date" tick={{ fill: "#52525b", fontSize: 10 }} />
                <YAxis tick={{ fill: "#52525b", fontSize: 10 }} tickFormatter={fmt} />
                <Tooltip contentStyle={{ background: "#131316", border: "1px solid #27272a", borderRadius: 6, color: "#e4e4e7", fontSize: 12 }}
                  formatter={(v: any) => [fmt(Number(v)), "Acumulado"]} />
                <ReferenceLine y={metaFat} stroke="#16a34a" strokeDasharray="6 3" strokeWidth={1} />
                <Area type="monotone" dataKey="acumulado" stroke="#a1a1aa" strokeWidth={2}
                  fill="#a1a1aa" fillOpacity={0.08} dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* BLOCO 2: Eficiencia do Funil */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-5">
            <SL>Conversao por Etapa do Funil</SL>
            <div className="space-y-3">
              {conversions.map((c: any) => {
                const color = c.rate >= 30 ? "#16a34a" : c.rate >= 15 ? "#eab308" : "#dc2626"
                return (
                  <div key={c.from}>
                    <div className="flex justify-between mb-1">
                      <span className="text-[12px]">{c.from} → {c.to}</span>
                      <span className="text-[13px] font-bold tabular-nums" style={{ color }}>{c.rate}%</span>
                    </div>
                    <div className="h-3 bg-secondary rounded-full overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(c.rate, 100)}%`, background: color }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <SL>Eficiencia SDR — Leads por Agendamento</SL>
            <p className="text-[11px] text-muted-foreground mb-3">Menos leads por agendamento = SDR mais eficiente</p>
            <div className="space-y-2">
              {sdrEfficiency.map((s: any) => {
                const color = s.leads_per_agend <= 5 ? "#16a34a" : s.leads_per_agend <= 10 ? "#eab308" : "#dc2626"
                return (
                  <div key={s.name} className="flex items-center justify-between py-1 border-b border-border/30">
                    <span className="text-[12px] font-medium">{s.name}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-muted-foreground">{s.taxa}% conv.</span>
                      <span className="text-[13px] font-bold tabular-nums" style={{ color }}>
                        {s.leads_per_agend} leads/agend
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* BLOCO 3: Ticket + Volume diario */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-5">
            <SL>Analise de Ticket por Closer</SL>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="text-center p-2 bg-secondary rounded">
                <p className="text-lg font-bold tabular-nums">{fmt(ticketMin)}</p>
                <p className="text-[9px] text-muted-foreground">Minimo</p>
              </div>
              <div className="text-center p-2 bg-secondary rounded">
                <p className="text-lg font-bold tabular-nums">{fmt(ticketAvg)}</p>
                <p className="text-[9px] text-muted-foreground">Media</p>
              </div>
              <div className="text-center p-2 bg-secondary rounded">
                <p className="text-lg font-bold tabular-nums">{fmt(ticketMax)}</p>
                <p className="text-[9px] text-muted-foreground">Maximo</p>
              </div>
            </div>
            <div className="space-y-2">
              {closers.filter((c: any) => c.vendas > 0).map((c: any) => {
                const ticket = Math.round(c.faturamento / c.vendas)
                const metaTicket = (metas as any).ticket_medio_meta || 26000
                const color = ticket >= metaTicket ? "#16a34a" : "#eab308"
                return (
                  <div key={c.name} className="flex items-center justify-between py-1 border-b border-border/30">
                    <span className="text-[12px] font-medium">{c.name}</span>
                    <span className="text-[13px] font-bold tabular-nums" style={{ color }}>{fmt(ticket)}</span>
                  </div>
                )
              })}
            </div>
            <p className="text-[10px] text-muted-foreground mt-2 tabular-nums">Meta ticket: {fmt((metas as any).ticket_medio_meta || 26000)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <SL>Vendas Diarias — Tendencia</SL>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={daily_trend} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="date" tick={{ fill: "#52525b", fontSize: 10 }} />
                <YAxis tick={{ fill: "#52525b", fontSize: 10 }} />
                <Tooltip contentStyle={{ background: "#131316", border: "1px solid #27272a", borderRadius: 6, color: "#e4e4e7", fontSize: 12 }}
                  formatter={(v: any, name: any) => [name === "faturamento" ? fmt(Number(v)) : v, name === "faturamento" ? "Fat." : "Vendas"]} />
                <Bar dataKey="vendas" fill="#a1a1aa" radius={[3, 3, 0, 0]}>
                  {daily_trend.map((d: any, i: number) => (
                    <Cell key={i} fill={d.vendas > 0 ? "#a1a1aa" : "#27272a"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* BLOCO 4: Performance Comparativa Closers */}
      <Card>
        <CardContent className="p-5">
          <SL>Performance Comparativa — Closers</SL>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Closer</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">Faturamento</TableHead>
                <TableHead className="text-right">Cash</TableHead>
                <TableHead className="text-right">Ticket</TableHead>
                <TableHead className="text-right">Conversao</TableHead>
                <TableHead className="text-right">% Meta Fat</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {closers.map((c: any) => {
                const ticket = c.vendas > 0 ? Math.round(c.faturamento / c.vendas) : 0
                const pctMeta = c.meta_fat > 0 ? Math.round((c.faturamento / c.meta_fat) * 100) : 0
                return (
                  <TableRow key={c.name}>
                    <TableCell className="font-semibold">{c.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.vendas}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(c.faturamento)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(c.cash_collected)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(ticket)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.conversao}%</TableCell>
                    <TableCell className="text-right">
                      <span className="font-semibold tabular-nums" style={{ color: statusColor(pctMeta) }}>{pctMeta}%</span>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* BLOCO 5: CAC */}
      {cac.available && (
        <Card>
          <CardContent className="p-5">
            <SL>Custo de Aquisicao — Meta Ads</SL>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {[
                { label: "Gasto Total", value: fmt(cac.total_spend) },
                { label: "CAC", value: fmt(cac.cac) },
                { label: "CPL", value: fmt(cac.cpl) },
                { label: "Payback", value: `${cac.payback_ratio}x` },
                { label: "Leads Ads", value: fmtNum(cac.total_leads_ads) },
              ].map(m => (
                <div key={m.label} className="text-center p-3 bg-secondary rounded-lg">
                  <p className="text-lg font-bold font-heading tabular-nums">{m.value}</p>
                  <p className="text-[9px] text-muted-foreground uppercase">{m.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 p-3 bg-secondary/50 rounded-lg">
              <p className="text-[11px] text-muted-foreground">
                ROI estimado: cada R$ 1 em ads gera R$ {kpis.faturamento > 0 && cac.total_spend > 0 ? (kpis.faturamento / cac.total_spend).toFixed(1) : "?"} em faturamento
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* BLOCO 6: Qualidade de Lead */}
      <Card>
        <CardContent className="p-5">
          <SL>Qualidade de Lead por Score — Distribuicao</SL>
          <div className="space-y-2">
            {(data.lead_scoring || []).sort((a: any, b: any) => b.value - a.value).map((s: any) => {
              const total = (data.lead_scoring || []).reduce((sum: number, x: any) => sum + x.value, 0)
              const pct = total > 0 ? Math.round((s.value / total) * 100) : 0
              const colors: Record<string, string> = {
                "Muito Qualificado": "#16a34a",
                "Qualificado": "#3b82f6",
                "Neutro": "#a1a1aa",
                "Semi Desqualificado": "#dc2626",
              }
              const color = colors[s.label] || "#71717a"
              return (
                <div key={s.label}>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[12px] font-medium" style={{ color }}>{s.label}</span>
                    <span className="text-[12px] tabular-nums text-muted-foreground">{s.value} ({pct}%)</span>
                  </div>
                  <div className="h-2 bg-secondary rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, background: `${color}60` }} />
                  </div>
                </div>
              )
            })}
          </div>
          {lossReasons?.available && (
            <div className="mt-4 pt-3 border-t border-border/30">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">Top Motivos de Perda</p>
              {(lossReasons.reasons || []).slice(0, 4).map((r: any) => (
                <p key={r.reason} className="text-[11px] text-muted-foreground">
                  • {r.reason}: {r.count} ({r.pct}%)
                </p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
