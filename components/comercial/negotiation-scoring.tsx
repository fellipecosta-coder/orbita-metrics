"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell, PieChart, Pie, Legend } from "recharts"
import type { NegotiationTime, LeadScoring } from "@/lib/types"

const BAR_COLORS = ["var(--chart-3)", "var(--chart-2)", "var(--chart-1)", "var(--chart-4)", "var(--chart-5)"]
const PIE_COLORS = ["var(--chart-3)", "var(--chart-1)", "var(--chart-4)", "var(--chart-2)", "var(--chart-5)", "#444"]

export function NegotiationTimeCard({ data }: { data: NegotiationTime }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Tempo de Negociacao</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex gap-8 mb-4">
          <div className="text-center">
            <p className="text-3xl font-bold font-heading text-primary">{data.media_dias}</p>
            <p className="text-[11px] uppercase text-muted-foreground">Media (dias)</p>
          </div>
          <div className="text-center">
            <p className="text-3xl font-bold font-heading text-primary">{data.mediana_dias}</p>
            <p className="text-[11px] uppercase text-muted-foreground">Mediana (dias)</p>
          </div>
        </div>
        {data.buckets.length > 0 && (
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data.buckets}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="range" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} />
              <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
              <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }}
                formatter={(v: any, _: any, e: any) => [`${v} (${e.payload.pct}%)`, "Vendas"]} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                {data.buckets.map((_, i) => <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Regra de Dataviz:
 * - <= 4 categorias: barras horizontais (mais legivel que pie/donut)
 * - > 4 categorias: pie chart com inner radius
 *
 * Referencia: Few, S. "Show Me the Numbers" — pie charts so para
 * composicao relativa com 5+ fatias de tamanho similar.
 */
export function LeadScoringCard({ data }: { data: LeadScoring[] }) {
  if (!data.length) return null
  const total = data.reduce((s, d) => s + d.value, 0)
  const sorted = [...data].sort((a, b) => b.value - a.value)
  const useHBar = data.length <= 4

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Qualificacao de Leads</CardTitle>
      </CardHeader>
      <CardContent>
        {useHBar ? (
          <div className="space-y-3">
            {sorted.map((d, i) => {
              const pct = total > 0 ? Math.round((d.value / total) * 100) : 0
              return (
                <div key={d.label}>
                  <div className="flex justify-between mb-1">
                    <span className="text-sm">{d.label}</span>
                    <span className="text-sm text-muted-foreground">{d.value} ({pct}%)</span>
                  </div>
                  <div className="h-6 bg-muted rounded-md overflow-hidden">
                    <div className="h-full rounded-md transition-all duration-700"
                      style={{ width: `${pct}%`, background: PIE_COLORS[i % PIE_COLORS.length] }} />
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={55} outerRadius={95} paddingAngle={2}>
                {data.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
              </Pie>
              <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }} />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span className="text-muted-foreground">{v}</span>} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  )
}
