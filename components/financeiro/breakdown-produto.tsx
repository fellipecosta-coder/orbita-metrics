"use client"

import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { BreakdownProdutoRow } from "@/lib/types/receita"

const fmtBRL = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

const COLORS = ["#34d399", "#38bdf8", "#fbbf24", "#a78bfa", "#f87171", "#9ca3af", "#67e8f9"]

interface Props {
  data: BreakdownProdutoRow[]
  mes: string
}

export function BreakdownProduto({ data, mes }: Props) {
  const items = data.slice(0, 7).map(d => ({
    name: d.produto,
    value: Math.round(d.total),
    n: d.n,
  }))
  const total = items.reduce((acc, i) => acc + i.value, 0)

  return (
    <Card className="border-zinc-800/60 bg-zinc-950/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-zinc-300">
          Mix por produto — {mes}
        </CardTitle>
        <p className="text-[11px] text-zinc-500">
          Receita do mês corrente, agregando vendas novas + renovações.
        </p>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-500">
            Sem dados no mês ainda.
          </p>
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={items}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={95}
                  paddingAngle={2}
                  stroke="#0a0a0a"
                  strokeWidth={2}
                >
                  {items.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    background: "#09090b",
                    border: "1px solid #27272a",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  labelStyle={{ color: "#e4e4e7" }}
                  formatter={(v, _name, entry) => {
                    const n = (entry as { payload?: { n?: number } } | undefined)?.payload?.n ?? 0
                    return [`${fmtBRL(Number(v))} (${n})`, "Receita"] as [string, string]
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }}
                  iconType="circle"
                  formatter={(value: string) => {
                    const item = items.find(i => i.name === value)
                    if (!item || total === 0) return value
                    return `${value} ${((item.value / total) * 100).toFixed(0)}%`
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
