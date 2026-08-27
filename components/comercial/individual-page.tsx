"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell,
} from "recharts"
import { fmt } from "@/lib/format"

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "#444"]

function ProgressBar({ pct, label }: { pct: number; label: string }) {
  const color = pct >= 100 ? "var(--chart-3)" : pct >= 70 ? "var(--chart-4)" : "var(--chart-1)"
  return (
    <div className="mb-3">
      <div className="flex justify-between mb-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xs font-semibold" style={{ color }}>{pct}%</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700"
          style={{ width: `${Math.min(pct, 100)}%`, background: color }} />
      </div>
    </div>
  )
}

function KPI({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{label}</p>
        <p className="text-xl font-bold font-heading">{value}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  )
}

interface Props {
  name: string; role: "sdr" | "closer"; year: number; month: number; onBack: () => void
}

export function IndividualPage({ name, role, year, month, onBack }: Props) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    const p = new URLSearchParams({ name, role, year: String(year), month: String(month) })
    fetch(`/api/individual_data?${p}`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
      .then(d => { setData(d); setLoading(false) })
      .catch(e => { setError(e.message); setLoading(false) })
  }, [name, role, year, month])

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-screen gap-4">
      <div className="h-10 w-10 border-3 border-border border-t-primary rounded-full animate-spin" />
      <span className="text-muted-foreground text-sm">Carregando perfil...</span>
    </div>
  )

  if (error || !data) return (
    <main className="max-w-[1440px] mx-auto px-6 py-6">
      <Button variant="outline" onClick={onBack}>Voltar</Button>
      <div className="mt-4 p-6 bg-destructive/10 border border-destructive rounded-xl text-center text-destructive">Erro: {error}</div>
    </main>
  )

  const isSDR = data.role === "sdr"

  return (
    <main className="max-w-[1440px] mx-auto px-6 py-6">
      <div className="flex items-center gap-4 mb-6">
        <Button variant="outline" onClick={onBack}>Voltar</Button>
        <div>
          <h1 className="text-2xl font-bold font-heading">{data.name}</h1>
          <p className="text-sm text-muted-foreground">
            {isSDR ? "SDR (Pre-Vendas)" : "Closer (Vendas)"} — {data.period_label}
          </p>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {isSDR ? (<>
          <KPI label="Leads" value={data.kpis.leads} />
          <KPI label="MQL" value={data.kpis.mql} sub={`${data.kpis.mql_rate}%`} />
          <KPI label="Agendamentos" value={data.kpis.agendamentos} />
          <KPI label="Conversao" value={`${data.kpis.taxa_conversao}%`} />
          <KPI label="Vendas" value={data.kpis.vendas} />
          <KPI label="Faturamento" value={fmt(data.kpis.faturamento)} />
          <KPI label="Ticket Medio" value={fmt(data.kpis.ticket_medio)} />
          <KPI label="Media/Dia" value={`${data.kpis.avg_leads_dia} leads`} sub={`${data.kpis.avg_agend_dia} agend.`} />
        </>) : (<>
          <KPI label="Agend. Recebidos" value={data.kpis.agendamentos_recebidos} />
          <KPI label="Vendas" value={data.kpis.vendas} />
          <KPI label="Conversao" value={`${data.kpis.conversao}%`} />
          <KPI label="Faturamento" value={fmt(data.kpis.faturamento)} />
          <KPI label="Cash Collected" value={fmt(data.kpis.cash_collected)} />
          <KPI label="% Recebido" value={`${data.kpis.pct_recebido}%`} />
          <KPI label="Ticket Medio" value={fmt(data.kpis.ticket_medio)} />
          <KPI label="Media/Dia" value={`${data.kpis.avg_vendas_dia} vendas`} />
        </>)}
      </div>

      <div className="grid md:grid-cols-2 gap-4 mb-6">
        {/* Metas */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground font-normal">Progresso vs Meta</CardTitle></CardHeader>
          <CardContent>
            {data.dias_uteis && (
              <p className="text-xs text-muted-foreground mb-3">
                {data.dias_uteis.elapsed}/{data.dias_uteis.total} dias uteis ({data.dias_uteis.restantes} restantes)
              </p>
            )}
            {isSDR ? (<>
              <ProgressBar pct={data.metas.pct_agendamentos} label={`Agendamentos (${data.kpis.agendamentos}/${data.metas.agendamentos})`} />
              <ProgressBar pct={data.metas.pct_fechamentos} label={`Fechamentos (${data.kpis.vendas}/${data.metas.fechamentos})`} />
              <ProgressBar pct={data.metas.pct_faturamento} label={`Faturamento (${fmt(data.kpis.faturamento)}/${fmt(data.metas.faturamento)})`} />
            </>) : (<>
              <ProgressBar pct={data.metas.pct_fechamentos} label={`Fechamentos (${data.kpis.vendas}/${data.metas.fechamentos})`} />
              <ProgressBar pct={data.metas.pct_faturamento} label={`Faturamento (${fmt(data.kpis.faturamento)}/${fmt(data.metas.faturamento)})`} />
            </>)}
          </CardContent>
        </Card>

        {/* Product mix */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground font-normal">Mix de Produtos</CardTitle></CardHeader>
          <CardContent>
            {data.product_mix.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={data.product_mix} dataKey="vendas" nameKey="produto" cx="50%" cy="50%" innerRadius={40} outerRadius={80} paddingAngle={2}>
                    {data.product_mix.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span className="text-muted-foreground">{v}</span>} />
                </PieChart>
              </ResponsiveContainer>
            ) : <p className="text-muted-foreground text-sm">Sem vendas</p>}
          </CardContent>
        </Card>
      </div>

      {/* Daily chart */}
      <Card className="mb-6">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-muted-foreground font-normal">
            {isSDR ? "Evolucao Diaria — Leads e Agendamentos" : "Evolucao Diaria — Vendas e Faturamento"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isSDR ? (
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={data.daily_leads.map((d: any, i: number) => ({
                date: d.date, leads: d.value, agendamentos: data.daily_appts[i]?.value || 0,
              }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="date" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
                <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="leads" name="Leads" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                <Line dataKey="agendamentos" name="Agendamentos" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={data.daily_vendas.map((d: any, i: number) => ({
                date: d.date, vendas: d.value, faturamento: data.daily_faturamento[i]?.value || 0,
              }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="date" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis yAxisId="left" tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} tickFormatter={fmt} />
                <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="left" dataKey="vendas" name="Vendas" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                <Line yAxisId="right" dataKey="faturamento" name="Faturamento" stroke="var(--chart-4)" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Top deals (Closer) */}
      {!isSDR && data.top_deals?.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground font-normal">Top 5 Maiores Vendas</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead><TableHead>Lead</TableHead><TableHead>Produto</TableHead>
                  <TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Data</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.top_deals.map((d: any, i: number) => (
                  <TableRow key={i}>
                    <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                    <TableCell className="font-semibold">{d.lead}</TableCell>
                    <TableCell>{d.produto}</TableCell>
                    <TableCell className="text-right">{fmt(d.valor)}</TableCell>
                    <TableCell className="text-right">{d.data}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Lead scoring (SDR) */}
      {isSDR && data.lead_scoring?.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground font-normal">Qualificacao dos Leads</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={data.lead_scoring} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={40} outerRadius={80} paddingAngle={2}>
                  {data.lead_scoring.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span className="text-muted-foreground">{v}</span>} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}
    </main>
  )
}
