"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend,
} from "recharts"
import type { DailyTrend } from "@/lib/types"
import { fmt, fmtK } from "@/lib/format"

export function TrendChart({ data }: { data: DailyTrend[] }) {
  if (!data.length) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Evolucao Diaria</CardTitle>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="date" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <YAxis yAxisId="left" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickFormatter={fmtK} />
            <YAxis yAxisId="right" orientation="right" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickFormatter={fmt} />
            <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }}
              formatter={(v: any, name: any) => [name === "Faturamento" ? fmt(Number(v)) : v, name]} />
            <Legend wrapperStyle={{ color: "var(--muted-foreground)", fontSize: 12 }} />
            <Bar yAxisId="left" dataKey="leads" name="Leads" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="left" dataKey="agendamentos" name="Agendamentos" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="left" dataKey="vendas" name="Vendas" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
            <Line yAxisId="right" dataKey="faturamento" name="Faturamento" stroke="var(--chart-4)" strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  )
}
