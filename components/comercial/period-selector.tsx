"use client"

/**
 * Period Selector — dropdown compacto no canto superior direito.
 * Inclui recortes: Hoje, Ontem, Esta Semana, Semana Passada, Mensal, Trimestral, YTD.
 * + Painel de resumo com vendas e faturamento do recorte selecionado.
 */

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import type { Filters } from "@/hooks/use-dashboard"
import { fmt, fmtNum } from "@/lib/format"

const PERIODS = [
  { key: "today",      label: "Hoje" },
  { key: "yesterday",  label: "Ontem" },
  { key: "this_week",  label: "Esta semana" },
  { key: "last_week",  label: "Sem. passada" },
  { key: "month",      label: "Este mês" },
  { key: "last_month", label: "Mês passado" },
  { key: "quarter",    label: "Trimestre" },
  { key: "semester",   label: "Semestre" },
  { key: "ytd",        label: "YTD" },
] as const

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]

interface Props {
  filters: Filters
  onFilter: (key: string, value: any) => void
  periodLabel?: string
  lastUpdated?: string
  // Resumo do recorte
  vendas?: number
  faturamento?: number
  agendamentos?: number
}

export function PeriodSelector({ filters, onFilter, periodLabel, lastUpdated, vendas, faturamento, agendamentos }: Props) {
  const currentYear = new Date().getFullYear()

  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Resumo do recorte */}
      {(vendas !== undefined || faturamento !== undefined) && (
        <div className="flex items-center gap-4 mr-2">
          {faturamento !== undefined && (
            <div className="text-right" data-testid="kpi-faturamento">
              <p className="text-sm font-bold font-heading tabular-nums" data-testid="kpi-faturamento-value">{fmt(faturamento)}</p>
              <p className="text-[9px] text-muted-foreground uppercase">Faturamento</p>
            </div>
          )}
          {vendas !== undefined && (
            <div className="text-right" data-testid="kpi-vendas">
              <p className="text-sm font-bold font-heading tabular-nums" data-testid="kpi-vendas-value">{vendas}</p>
              <p className="text-[9px] text-muted-foreground uppercase">Vendas</p>
            </div>
          )}
          {agendamentos !== undefined && (
            <div className="text-right">
              <p className="text-sm font-bold font-heading tabular-nums">{agendamentos}</p>
              <p className="text-[9px] text-muted-foreground uppercase">Agend.</p>
            </div>
          )}
          <Separator orientation="vertical" className="h-8" />
        </div>
      )}

      {/* Periodo */}
      <Select value={filters.period} onValueChange={v => onFilter("period", v)}>
        <SelectTrigger className="h-7 w-36 text-[11px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PERIODS.map(p => (
            <SelectItem key={p.key} value={p.key} className="text-[11px]">{p.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Mes (mensal) */}
      {filters.period === "month" && (
        <Select value={String(filters.month)} onValueChange={v => onFilter("month", Number(v))}>
          <SelectTrigger className="h-7 w-16 text-[11px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)} className="text-[11px]">{m}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {/* Trimestre */}
      {filters.period === "quarter" && (
        <Select value={filters.quarter} onValueChange={v => onFilter("quarter", v)}>
          <SelectTrigger className="h-7 w-16 text-[11px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {["Q1", "Q2", "Q3", "Q4"].map(q => <SelectItem key={q} value={q} className="text-[11px]">{q}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {/* Semestre */}
      {filters.period === "semester" && (
        <Select value={String(filters.semester)} onValueChange={v => onFilter("semester", Number(v))}>
          <SelectTrigger className="h-7 w-20 text-[11px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="1" className="text-[11px]">1o Sem</SelectItem>
            <SelectItem value="2" className="text-[11px]">2o Sem</SelectItem>
          </SelectContent>
        </Select>
      )}

      {/* Ano */}
      <Select value={String(filters.year)} onValueChange={v => onFilter("year", Number(v))}>
        <SelectTrigger className="h-7 w-16 text-[11px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[currentYear, currentYear - 1].map(y => (
            <SelectItem key={y} value={String(y)} className="text-[11px]">{y}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Periodo label + timestamp */}
      {periodLabel && (
        <>
          <Separator orientation="vertical" className="h-4" />
          <span className="text-[10px] text-muted-foreground/60 tabular-nums">{periodLabel}</span>
        </>
      )}
    </div>
  )
}
