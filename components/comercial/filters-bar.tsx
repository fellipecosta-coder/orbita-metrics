"use client"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import type { Filters } from "@/hooks/use-dashboard"

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]
const PERIODS = [
  { key: "month", label: "Mensal" },
  { key: "quarter", label: "Trimestral" },
  { key: "semester", label: "Semestral" },
  { key: "ytd", label: "YTD" },
] as const

interface Props {
  filters: Filters
  sdrs: string[]; closers: string[]; products: string[]
  onFilter: (key: string, value: any) => void
}

export function FiltersBar({ filters, sdrs, closers, products, onFilter }: Props) {
  const currentYear = new Date().getFullYear()
  return (
    <div className="flex flex-wrap items-end gap-3 mb-6">
      <div className="flex bg-card rounded-lg p-0.5 gap-0.5">
        {PERIODS.map(p => (
          <Button key={p.key} size="sm" variant={filters.period === p.key ? "default" : "ghost"}
            onClick={() => onFilter("period", p.key)} className="text-xs">
            {p.label}
          </Button>
        ))}
      </div>

      <FilterSelect label="Ano" value={String(filters.year)} onValue={v => onFilter("year", Number(v))}
        items={[currentYear, currentYear - 1, currentYear - 2].map(y => ({ value: String(y), label: String(y) }))} />

      {filters.period === "month" && (
        <FilterSelect label="Mes" value={String(filters.month)} onValue={v => onFilter("month", Number(v))}
          items={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
      )}
      {filters.period === "quarter" && (
        <FilterSelect label="Trimestre" value={filters.quarter} onValue={v => onFilter("quarter", v)}
          items={["Q1", "Q2", "Q3", "Q4"].map(q => ({ value: q, label: q }))} />
      )}
      {filters.period === "semester" && (
        <FilterSelect label="Semestre" value={String(filters.semester)} onValue={v => onFilter("semester", Number(v))}
          items={[{ value: "1", label: "1o Sem" }, { value: "2", label: "2o Sem" }]} />
      )}

      <FilterSelect label="SDR" value={filters.sdr || "__all"} onValue={v => onFilter("sdr", v === "__all" ? "" : v)}
        items={[{ value: "__all", label: "Todos" }, ...sdrs.map(s => ({ value: s, label: s }))]} />
      <FilterSelect label="Closer" value={filters.closer || "__all"} onValue={v => onFilter("closer", v === "__all" ? "" : v)}
        items={[{ value: "__all", label: "Todos" }, ...closers.map(c => ({ value: c, label: c }))]} />
      <FilterSelect label="Produto" value={filters.product || "__all"} onValue={v => onFilter("product", v === "__all" ? "" : v)}
        items={[{ value: "__all", label: "Todos" }, ...products.map(p => ({ value: p, label: p }))]} />
    </div>
  )
}

function FilterSelect({ label, value, onValue, items }: {
  label: string; value: string; onValue: (v: string) => void
  items: { value: string; label: string }[]
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <Select value={value} onValueChange={onValue}>
        <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          {items.map(it => <SelectItem key={it.value} value={it.value}>{it.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}
