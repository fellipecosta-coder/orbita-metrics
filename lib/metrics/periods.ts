// Conversão de PeriodKey para janelas {start, end} em ISO YYYY-MM-DD (BRT).
//
// IMPORTANTE: usar BRT (UTC-3) consistentemente. PRD §5.6: máximo 365 dias por query.

import type { PeriodKey } from "./types"

const MS_PER_DAY = 24 * 60 * 60 * 1000
const MAX_DAYS = 365

function toISO(d: Date): string {
  // Formata Date como YYYY-MM-DD em BRT
  const brt = new Date(d.getTime() - 3 * 60 * 60 * 1000)
  return brt.toISOString().slice(0, 10)
}

function today(): Date {
  const now = new Date()
  // zero horas BRT = 03:00 UTC
  const brtToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 0, 0)
  )
  return brtToday
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * MS_PER_DAY)
}

function startOfWeek(d: Date): Date {
  // Segunda = 1; ISO week starts Monday
  const dow = d.getUTCDay() // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow
  return addDays(d, offset)
}

function startOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 3, 0, 0))
}

function endOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 3, 0, 0))
}

function startOfQuarter(d: Date): Date {
  const q = Math.floor(d.getUTCMonth() / 3)
  return new Date(Date.UTC(d.getUTCFullYear(), q * 3, 1, 3, 0, 0))
}

function endOfQuarter(d: Date): Date {
  const q = Math.floor(d.getUTCMonth() / 3)
  return new Date(Date.UTC(d.getUTCFullYear(), q * 3 + 3, 0, 3, 0, 0))
}

function startOfYear(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), 0, 1, 3, 0, 0))
}

export function resolvePeriod(
  period: PeriodKey,
  customStart?: string,
  customEnd?: string
): { start: string; end: string } {
  const t = today()
  let start: Date
  let end: Date

  switch (period) {
    case "today":
      start = t
      end = t
      break
    case "yesterday":
      start = addDays(t, -1)
      end = addDays(t, -1)
      break
    case "last_7_days":
      start = addDays(t, -6)
      end = t
      break
    case "last_14_days":
      start = addDays(t, -13)
      end = t
      break
    case "last_30_days":
      start = addDays(t, -29)
      end = t
      break
    case "this_week":
      start = startOfWeek(t)
      end = t
      break
    case "last_week": {
      // Semana anterior: Seg–Dom do calendário (corte limpo, sem rolling)
      const thisWeekStart = startOfWeek(t)
      end = addDays(thisWeekStart, -1) // Dom da semana passada
      start = addDays(thisWeekStart, -7) // Seg da semana passada
      break
    }
    case "this_month":
    case "mtd":
      start = startOfMonth(t)
      end = t
      break
    case "last_month": {
      // Mês anterior completo: 1° ao último dia
      const prevMonthEnd = addDays(startOfMonth(t), -1)
      start = startOfMonth(prevMonthEnd)
      end = prevMonthEnd
      break
    }
    case "this_quarter":
    case "qtd":
      start = startOfQuarter(t)
      end = t
      break
    case "last_quarter": {
      // Trimestre anterior completo
      const thisQStart = startOfQuarter(t)
      const prevQEnd = addDays(thisQStart, -1)
      start = startOfQuarter(prevQEnd)
      end = prevQEnd
      break
    }
    case "ytd":
      start = startOfYear(t)
      end = t
      break
    case "custom": {
      if (!customStart || !customEnd) {
        throw new Error("period=custom requer start_date e end_date")
      }
      // Valida limite de 365 dias mesmo em custom
      const cs = new Date(customStart + "T03:00:00Z")
      const ce = new Date(customEnd + "T03:00:00Z")
      const daysCustom = Math.round((ce.getTime() - cs.getTime()) / MS_PER_DAY) + 1
      if (daysCustom > MAX_DAYS) {
        throw new Error(`Período excede ${MAX_DAYS} dias (recebido: ${daysCustom})`)
      }
      return { start: customStart, end: customEnd }
    }
    default:
      throw new Error(`Período desconhecido: ${period as string}`)
  }

  // Limite PRD §5.6
  const days = Math.round((end.getTime() - start.getTime()) / MS_PER_DAY) + 1
  if (days > MAX_DAYS) {
    throw new Error(`Período excede ${MAX_DAYS} dias (recebido: ${days})`)
  }

  return { start: toISO(start), end: toISO(end) }
}

/**
 * Devolve a janela imediatamente anterior (mesma duração) — pra `comparison: previous_period`.
 */
export function previousPeriod(start: string, end: string): { start: string; end: string } {
  const s = new Date(start + "T03:00:00Z")
  const e = new Date(end + "T03:00:00Z")
  const days = Math.round((e.getTime() - s.getTime()) / MS_PER_DAY) + 1
  const prevEnd = addDays(s, -1)
  const prevStart = addDays(prevEnd, -(days - 1))
  return { start: toISO(prevStart), end: toISO(prevEnd) }
}

// Helper: month name + day count utilities (usados em outros lugares)
export function todayBRT(): string {
  return toISO(today())
}

export { startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear }
