// Agregações da demo: transformam o dataset sintético nos shapes que a UI espera.
// Espelham o que as queries SQL faziam em produção — aqui em TypeScript puro,
// sobre dados em memória.

import { getDataset, type VendaRow, type LeadRow, type AgendaRow } from "./dataset"

export interface Period {
  start: string
  end: string
  label: string
}

export function inRange(d: string, p: Period): boolean {
  return d >= p.start && d <= p.end
}

export interface Slice {
  leads: LeadRow[]
  agendamentos: AgendaRow[]
  vendas: VendaRow[]
  period: Period
}

export function slice(p: Period): Slice {
  const ds = getDataset()
  return {
    leads: ds.leads.filter((l) => inRange(l.data, p)),
    agendamentos: ds.agendamentos.filter((a) => inRange(a.data, p)),
    vendas: ds.vendas.filter((v) => inRange(v.data, p)),
    period: p,
  }
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export const pct = (part: number, total: number) => (total > 0 ? +((part / total) * 100).toFixed(1) : 0)
export const round = (n: number) => Math.round(n)

/** Agrupa por chave e devolve pares [chave, itens] ordenados por um extrator. */
export function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    const cur = m.get(k)
    if (cur) cur.push(r)
    else m.set(k, [r])
  }
  return m
}

/** Lista de dias (ISO) entre start e end, inclusive. */
export function daysOf(p: Period): string[] {
  const out: string[] = []
  const d = new Date(p.start + "T00:00:00")
  const end = new Date(p.end + "T00:00:00")
  while (d <= end) {
    out.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    )
    d.setDate(d.getDate() + 1)
  }
  return out
}

/** Dias úteis (seg–sex) num período — usado nas metas diárias. */
export function businessDays(p: Period): number {
  return daysOf(p).filter((d) => {
    const dow = new Date(d + "T00:00:00").getDay()
    return dow >= 1 && dow <= 5
  }).length
}

/** Período imediatamente anterior, de mesma duração — base dos deltas. */
export function previousPeriod(p: Period): Period {
  const s = new Date(p.start + "T00:00:00")
  const e = new Date(p.end + "T00:00:00")
  const span = Math.round((e.getTime() - s.getTime()) / 86400000) + 1
  const prevEnd = new Date(s)
  prevEnd.setDate(prevEnd.getDate() - 1)
  const prevStart = new Date(prevEnd)
  prevStart.setDate(prevStart.getDate() - span + 1)
  const f = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  return { start: f(prevStart), end: f(prevEnd), label: "Período anterior" }
}

/** Variação percentual entre atual e anterior (null quando não há base). */
export function delta(cur: number, prev: number): number | null {
  if (!prev) return null
  return +(((cur - prev) / prev) * 100).toFixed(1)
}

/** Série diária compactada em N pontos — alimenta as sparklines. */
export function sparkline(values: number[], points = 14): number[] {
  if (values.length <= points) return values.map(round)
  const bucket = Math.ceil(values.length / points)
  const out: number[] = []
  for (let i = 0; i < values.length; i += bucket) {
    out.push(round(sum(values.slice(i, i + bucket))))
  }
  return out.slice(-points)
}
