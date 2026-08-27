"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine,
} from "recharts"
import type { DailyTrend } from "@/lib/types"
import { fmt } from "@/lib/format"

function CustomDot(props: any) {
  const { cx, cy, payload } = props
  if (!cx || !cy) return null
  const val = payload.faturamento
  const size = val > 0 ? Math.min(Math.max(val / 5000, 3), 7) : 0
  if (size === 0) return null
  return (
    <g>
      <circle cx={cx} cy={cy} r={size + 4} fill="#e4e4e7" opacity={0.08} />
      <circle cx={cx} cy={cy} r={size + 2} fill="#e4e4e7" opacity={0.15} />
      <circle cx={cx} cy={cy} r={size} fill="#a1a1aa" stroke="#e4e4e7" strokeWidth={1} />
    </g>
  )
}

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="rounded-lg border border-border bg-background p-3 shadow-lg">
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <p className="text-xl font-bold font-heading">{fmt(d.faturamento)}</p>
      <div className="flex gap-3 text-xs text-muted-foreground mt-1">
        <span>{d.vendas} vendas</span>
        <span>{d.agendamentos} agend.</span>
        <span>{d.leads} leads</span>
      </div>
    </div>
  )
}

const MIN_DAYS_FOR_TIMESERIES = 3

export function RevenueChart({ data, metaDiaria }: { data: DailyTrend[]; metaDiaria?: number }) {
  if (!data.length) return null

  // Regra de densidade: serie temporal so com 3+ dias de dados reais
  const daysWithData = data.filter(d => d.faturamento > 0).length
  if (daysWithData < MIN_DAYS_FOR_TIMESERIES) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-normal text-muted-foreground">Faturamento — Serie Temporal</CardTitle>
        </CardHeader>
        <CardContent className="text-center py-8">
          <p className="text-muted-foreground text-sm mb-2">
            {daysWithData === 0 ? "Nenhum dado de faturamento no periodo" :
             `Apenas ${daysWithData} dia(s) com dados — minimo 3 para serie temporal`}
          </p>
          {daysWithData > 0 && (
            <div className="flex justify-center gap-6 mt-4">
              {data.filter(d => d.faturamento > 0).map(d => (
                <div key={d.date} className="text-center">
                  <p className="text-2xl font-bold font-heading text-primary">{fmt(d.faturamento)}</p>
                  <p className="text-xs text-muted-foreground">{d.date}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Faturamento — Serie Temporal</CardTitle>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={360}>
          <AreaChart data={data} margin={{ top: 10, right: 20, bottom: 5, left: 10 }}>
            <defs>
              <linearGradient id="glowGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a1a1aa" stopOpacity={0.4} />
                <stop offset="40%" stopColor="#a1a1aa" stopOpacity={0.15} />
                <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0} />
              </linearGradient>
              <filter id="glow">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="date" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <YAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickFormatter={fmt} />
            <Tooltip content={<CustomTooltip />} />
            {metaDiaria && metaDiaria > 0 && (
              <ReferenceLine y={metaDiaria} stroke="var(--signal-warning)" strokeDasharray="8 4" strokeWidth={1.5}
                label={{ value: `Meta ${fmt(metaDiaria)}`, fill: "var(--signal-warning)", fontSize: 11, position: "insideTopRight" }} />
            )}
            <Area type="monotone" dataKey="faturamento" stroke="#a1a1aa" strokeWidth={2.5}
              fill="url(#glowGrad)" filter="url(#glow)" dot={<CustomDot />}
              activeDot={{ r: 6, stroke: "#a1a1aa", strokeWidth: 2, fill: "#fff" }} />
          </AreaChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  )
}
