"use client"

import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { ReceitaMesRow } from "@/lib/types/receita"

const fmtBRL = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

const fmtBRLcompact = (v: number) => {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${v.toFixed(0)}`
}

const MES_LABEL: Record<string, string> = {
  "01": "jan", "02": "fev", "03": "mar", "04": "abr",
  "05": "mai", "06": "jun", "07": "jul", "08": "ago",
  "09": "set", "10": "out", "11": "nov", "12": "dez",
}
const labelMes = (m: string) => {
  const [y, mm] = m.split("-")
  return `${MES_LABEL[mm] ?? mm}/${y.slice(2)}`
}

interface Props {
  data: ReceitaMesRow[]
}

export function HistoricoMensal({ data }: Props) {
  const chartData = data.map(r => ({
    mes: labelMes(r.mes),
    "Vendas novas": Math.round(r.vendas_novas_total),
    Renovações: Math.round(r.renovacoes_total),
    Ingressos: Math.round(r.ingressos_total),
    total: r.total,
  }))

  return (
    <Card className="border-zinc-800/60 bg-zinc-950/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-zinc-300">
          Histórico mensal — 13 meses
        </CardTitle>
        <p className="text-[11px] text-zinc-500">
          Receita realizada por categoria, mês a mês.
        </p>
      </CardHeader>
      <CardContent>
        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: 8, bottom: 0 }}>
              <CartesianGrid stroke="#27272a" vertical={false} strokeDasharray="3 3" />
              <XAxis
                dataKey="mes"
                stroke="#52525b"
                fontSize={11}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke="#52525b"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={fmtBRLcompact}
                width={56}
              />
              <Tooltip
                contentStyle={{
                  background: "#09090b",
                  border: "1px solid #27272a",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                labelStyle={{ color: "#e4e4e7", marginBottom: 4 }}
                formatter={(v) => fmtBRL(Number(v))}
              />
              <Legend
                wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }}
                iconType="circle"
              />
              <Bar dataKey="Vendas novas" stackId="a" fill="#34d399" radius={[0, 0, 0, 0]} />
              <Bar dataKey="Renovações" stackId="a" fill="#38bdf8" radius={[0, 0, 0, 0]} />
              <Bar dataKey="Ingressos" stackId="a" fill="#fbbf24" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}
