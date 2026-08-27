"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import type { RankingCloserRow } from "@/lib/types/receita"

const fmtBRL = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

interface Props {
  data: RankingCloserRow[]
  mes: string
}

export function RankingClosers({ data, mes }: Props) {
  const top = data.slice(0, 10)
  const max = Math.max(1, ...top.map(r => r.total))

  return (
    <Card className="border-zinc-800/60 bg-zinc-950/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-zinc-300">
          Ranking de closers — {mes}
        </CardTitle>
        <p className="text-[11px] text-zinc-500">
          Vendas novas registradas no #novas-vendas no mês corrente.
        </p>
      </CardHeader>
      <CardContent className="px-2">
        {top.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-zinc-500">
            Nenhuma venda registrada no mês ainda.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-zinc-800/80 hover:bg-transparent">
                <TableHead className="h-9 px-3 text-[11px] uppercase tracking-wider text-zinc-500">Closer</TableHead>
                <TableHead className="h-9 px-2 text-right text-[11px] uppercase tracking-wider text-zinc-500">N</TableHead>
                <TableHead className="h-9 px-3 text-right text-[11px] uppercase tracking-wider text-zinc-500">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {top.map((r, i) => {
                const pct = (r.total / max) * 100
                return (
                  <TableRow key={r.closer + i} className="border-zinc-900/80 hover:bg-zinc-900/30">
                    <TableCell className="px-3 py-2.5">
                      <div className="relative">
                        <div
                          className="absolute inset-y-0 left-0 -my-0.5 rounded bg-emerald-500/10"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="relative font-medium text-zinc-200">{r.closer}</span>
                      </div>
                    </TableCell>
                    <TableCell className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{r.n}</TableCell>
                    <TableCell className="px-3 py-2.5 text-right tabular-nums font-medium text-white">
                      {fmtBRL(r.total)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
