"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from "recharts"
import type { ProductMix, PaymentMethod } from "@/lib/types"
import { fmt } from "@/lib/format"

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "#444"]

export function ProductMixCard({ data }: { data: ProductMix[] }) {
  if (!data.length) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Vendas por Produto</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid md:grid-cols-2 gap-4">
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={data} dataKey="faturamento" nameKey="produto" cx="50%" cy="50%" innerRadius={50} outerRadius={90} paddingAngle={2}>
                {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }}
                formatter={(v: any) => fmt(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span className="text-muted-foreground">{v}</span>} />
            </PieChart>
          </ResponsiveContainer>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Produto</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">Fat.</TableHead>
                <TableHead className="text-right">%</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map(p => (
                <TableRow key={p.produto}>
                  <TableCell className="font-semibold">{p.produto}</TableCell>
                  <TableCell className="text-right">{p.vendas}</TableCell>
                  <TableCell className="text-right">{fmt(p.faturamento)}</TableCell>
                  <TableCell className="text-right">{p.pct_faturamento}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

export function PaymentMethodsCard({ data }: { data: PaymentMethod[] }) {
  if (!data.length) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Formas de Pagamento</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Metodo</TableHead>
              <TableHead className="text-right">Vendas</TableHead>
              <TableHead className="text-right">Faturamento</TableHead>
              <TableHead className="text-right">Cash</TableHead>
              <TableHead className="text-right">% Recebido</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map(m => (
              <TableRow key={m.metodo}>
                <TableCell className="font-semibold">{m.metodo}</TableCell>
                <TableCell className="text-right">{m.vendas}</TableCell>
                <TableCell className="text-right">{fmt(m.faturamento)}</TableCell>
                <TableCell className="text-right">{fmt(m.cash_collected)}</TableCell>
                <TableCell className="text-right">
                  <span className={m.pct_recebido >= 80 ? "text-chart-3" : m.pct_recebido >= 50 ? "text-chart-4" : "text-primary"}>
                    {m.pct_recebido}%
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
