// Resolver de período da demo — espelha a semântica do resolver de produção.

import type { Period } from "./aggregate"

const MESES = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"]

const f = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

export function resolvePeriod(
  p: string,
  year: number,
  month: number,
  quarter?: string,
  semester?: number,
  custom?: { start?: string | null; end?: string | null },
): Period {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayIso = f(today)

  switch (p) {
    case "today":
      return { start: todayIso, end: todayIso, label: "Hoje" }

    case "yesterday": {
      const d = new Date(today); d.setDate(d.getDate() - 1)
      return { start: f(d), end: f(d), label: "Ontem" }
    }

    case "this_week": {
      const d = new Date(today)
      const dow = d.getDay() || 7
      d.setDate(d.getDate() - dow + 1)
      return { start: f(d), end: todayIso, label: "Semana atual" }
    }

    case "last_week": {
      const end = new Date(today)
      const dow = end.getDay() || 7
      end.setDate(end.getDate() - dow)
      const start = new Date(end); start.setDate(start.getDate() - 6)
      return { start: f(start), end: f(end), label: "Semana anterior" }
    }

    case "last_month": {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1)
      const end = new Date(today.getFullYear(), today.getMonth(), 0)
      return { start: f(start), end: f(end), label: `${MESES[start.getMonth()]}/${start.getFullYear()}` }
    }

    case "last_7_days":
    case "last_14_days":
    case "last_30_days": {
      const n = p === "last_7_days" ? 7 : p === "last_14_days" ? 14 : 30
      const start = new Date(today); start.setDate(start.getDate() - (n - 1))
      return { start: f(start), end: todayIso, label: `Últimos ${n} dias` }
    }

    case "quarter":
    case "qtd": {
      const q = quarter ? parseInt(quarter.slice(1), 10) : Math.floor(today.getMonth() / 3) + 1
      const sm = (q - 1) * 3
      const start = new Date(year, sm, 1)
      const end = p === "qtd" ? today : new Date(year, sm + 3, 0)
      return { start: f(start), end: f(end), label: `Q${q}/${year}` }
    }

    case "semester": {
      const s = semester ?? 1
      const start = new Date(year, (s - 1) * 6, 1)
      const end = new Date(year, (s - 1) * 6 + 6, 0)
      return { start: f(start), end: f(end), label: `${s}º semestre/${year}` }
    }

    case "year": {
      return { start: `${year}-01-01`, end: `${year}-12-31`, label: String(year) }
    }

    case "ytd": {
      return { start: `${today.getFullYear()}-01-01`, end: todayIso, label: `${today.getFullYear()} (YTD)` }
    }

    case "custom": {
      if (custom?.start && custom?.end) {
        return { start: custom.start, end: custom.end, label: "Período personalizado" }
      }
      break
    }
  }

  // Default e "month"/"mtd": mês de referência. Se for o mês corrente, corta em hoje.
  const start = new Date(year, month - 1, 1)
  const fim = new Date(year, month, 0)
  const isCurrent = year === today.getFullYear() && month === today.getMonth() + 1
  const end = isCurrent && fim > today ? today : fim
  return { start: f(start), end: f(end), label: `${MESES[month - 1]}/${year}` }
}
