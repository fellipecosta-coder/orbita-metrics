"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import type { KPIs, KPIDelta } from "@/lib/types"
import { fmt, fmtNum } from "@/lib/format"

function Delta({ value }: { value?: number | null }) {
  if (value === undefined || value === null) return null
  const pct = Math.round(value * 100)
  return (
    <Badge variant={pct > 0 ? "default" : pct < 0 ? "destructive" : "secondary"} className="text-xs">
      {pct > 0 ? "↑" : pct < 0 ? "↓" : ""} {Math.abs(pct)}%
    </Badge>
  )
}

export function KPICards({ kpis, delta }: { kpis: KPIs; delta: KPIDelta }) {
  const cards = [
    { label: "Faturamento", value: fmt(kpis.faturamento), d: delta.faturamento },
    { label: "Cash Collected", value: fmt(kpis.cash_collected), d: delta.cash_collected },
    { label: "% Recebido", value: `${kpis.pct_recebido}%`, d: undefined },
    { label: "Vendas", value: fmtNum(kpis.volume_vendas), d: delta.volume_vendas },
    { label: "Ticket Medio", value: fmt(kpis.ticket_medio), d: undefined },
    { label: "Leads", value: fmtNum(kpis.total_leads), d: delta.total_leads },
    { label: "Agendamentos", value: fmtNum(kpis.total_agendamentos), d: delta.total_agendamentos },
    { label: "Conversao", value: `${kpis.taxa_conversao}%`, d: undefined },
  ]

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {cards.map(c => (
        <Card key={c.label} className="hover:border-primary/50 transition-colors">
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{c.label}</p>
            <p className="text-2xl font-bold font-heading">{c.value}</p>
            <Delta value={c.d} />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
