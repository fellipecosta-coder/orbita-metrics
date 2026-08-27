"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { CloserRanking, SDRRanking } from "@/lib/types"
import { fmt } from "@/lib/format"

function ConvBadge({ value, thresholds }: { value: number; thresholds: [number, number] }) {
  const color = value >= thresholds[0] ? "text-chart-3" : value >= thresholds[1] ? "text-chart-4" : "text-primary"
  return <span className={`font-semibold ${color}`}>{value}%</span>
}

export function CloserTable({ data, onSelect }: { data: CloserRanking[]; onSelect?: (n: string) => void }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Ranking de Closers</CardTitle>
      </CardHeader>
      <CardContent>
        {!data.length ? <p className="text-muted-foreground text-sm">Sem dados</p> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">#</TableHead>
                <TableHead>Closer</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">Faturamento</TableHead>
                <TableHead className="text-right">Cash</TableHead>
                <TableHead className="text-right">Conv.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((c, i) => (
                <TableRow key={c.name}>
                  <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                  <TableCell>
                    <button onClick={() => onSelect?.(c.name)}
                      className="font-semibold border-b border-dashed border-border hover:text-primary hover:border-primary transition-colors">
                      {c.name}
                    </button>
                  </TableCell>
                  <TableCell className="text-right">{c.vendas}</TableCell>
                  <TableCell className="text-right">{fmt(c.faturamento)}</TableCell>
                  <TableCell className="text-right">{fmt(c.cash_collected)}</TableCell>
                  <TableCell className="text-right"><ConvBadge value={c.conversao} thresholds={[50, 30]} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

export function SDRTable({ data, onSelect }: { data: SDRRanking[]; onSelect?: (n: string) => void }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-normal text-muted-foreground">Ranking de SDRs</CardTitle>
      </CardHeader>
      <CardContent>
        {!data.length ? <p className="text-muted-foreground text-sm">Sem dados</p> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">#</TableHead>
                <TableHead>SDR</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">Agend.</TableHead>
                <TableHead className="text-right">Conv.</TableHead>
                <TableHead className="text-right text-zinc-500">Fat. Atrib.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((s, i) => (
                <TableRow key={s.name}>
                  <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                  <TableCell>
                    <button onClick={() => onSelect?.(s.name)}
                      className="font-semibold border-b border-dashed border-border hover:text-primary hover:border-primary transition-colors">
                      {s.name}
                    </button>
                  </TableCell>
                  <TableCell className="text-right">{s.leads}</TableCell>
                  <TableCell className="text-right">{s.agendamentos}</TableCell>
                  <TableCell className="text-right"><ConvBadge value={s.taxa_conversao} thresholds={[30, 20]} /></TableCell>
                  <TableCell className="text-right text-zinc-500">{fmt(s.faturamento_atribuido ?? s.faturamento ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
