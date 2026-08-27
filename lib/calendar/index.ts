// Contexto de calendário canônico — fonte única de verdade para datas em todo o sistema.
// Sem dependências externas, sem DB. Puro cálculo a partir da data/hora do servidor (BRT).

import { isHoliday } from "./holidays"
import { getUpcomingEvents, type CalendarEvent } from "./events"

export type { CalendarEvent }

export interface CalendarContext {
  // Identidade do dia
  today: string             // "2026-06-05"
  weekday: string           // "sexta-feira"
  weekday_short: string     // "Sex"
  day_of_month: number      // 5
  month: number             // 6
  month_name: string        // "junho"
  month_name_short: string  // "jun"
  year: number              // 2026

  // Posição no mês — dias corridos
  days_in_month: number         // 30
  days_elapsed: number          // 5  (1º até hoje, inclusive)
  days_remaining: number        // 25 (amanhã até fim do mês)
  pct_month_elapsed: number     // 16.7

  // Dias úteis (seg–sex, excluindo feriados nacionais brasileiros)
  business_days_in_month: number    // ex: 21
  business_days_elapsed: number     // úteis já passados (inclusive hoje se útil)
  business_days_remaining: number   // úteis que ainda virão (exclusive hoje)
  pct_business_elapsed: number      // % dos dias úteis do mês já consumida

  // Contexto de ritmo
  is_business_day: boolean          // hoje é dia útil?
  days_until_month_end: number      // dias corridos restantes (exclusive hoje)
  week_of_month: number             // semana do mês (1–5)

  // Eventos — hoje + próximos 21 dias
  today_events: CalendarEvent[]     // eventos/datas especiais hoje
  upcoming_events: CalendarEvent[]  // eventos nos próximos 21 dias (exclusive hoje)
  next_event: CalendarEvent | null  // próximo evento mais próximo
}

const WEEKDAYS = ["domingo","segunda-feira","terça-feira","quarta-feira","quinta-feira","sexta-feira","sábado"]
const WEEKDAYS_SHORT = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"]
const MONTHS = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"]
const MONTHS_SHORT = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"]

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

function isWorkday(d: Date): boolean {
  const dow = d.getDay()
  if (dow === 0 || dow === 6) return false
  return !isHoliday(d)
}

export function getCalendarContext(now?: Date): CalendarContext {
  const ref = now ?? new Date()

  // Tudo calculado em horário de Brasília (UTC-3)
  const brt = new Date(ref.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))

  const year = brt.getFullYear()
  const month = brt.getMonth() + 1
  const day = brt.getDate()
  const dow = brt.getDay()

  const daysTotal = daysInMonth(year, month)
  const daysElapsed = day
  const daysRemaining = daysTotal - day

  let bizTotal = 0, bizElapsed = 0, bizRemaining = 0
  for (let d = 1; d <= daysTotal; d++) {
    const date = new Date(year, month - 1, d)
    if (isWorkday(date)) {
      bizTotal++
      if (d <= day) bizElapsed++
      else bizRemaining++
    }
  }

  const today = `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`
  const todayDate = new Date(year, month - 1, day)

  // Eventos
  const allUpcoming = getUpcomingEvents(today, 21)
  const todayEvents = allUpcoming.filter((e) => e.days_away === 0)
  const upcomingEvents = allUpcoming.filter((e) => e.days_away > 0)
  const nextEvent = upcomingEvents.length > 0 ? upcomingEvents[0] : null

  return {
    today,
    weekday: WEEKDAYS[dow],
    weekday_short: WEEKDAYS_SHORT[dow],
    day_of_month: day,
    month,
    month_name: MONTHS[month - 1],
    month_name_short: MONTHS_SHORT[month - 1],
    year,

    days_in_month: daysTotal,
    days_elapsed: daysElapsed,
    days_remaining: daysRemaining,
    pct_month_elapsed: Math.round((daysElapsed / daysTotal) * 1000) / 10,

    business_days_in_month: bizTotal,
    business_days_elapsed: bizElapsed,
    business_days_remaining: bizRemaining,
    pct_business_elapsed: bizTotal > 0 ? Math.round((bizElapsed / bizTotal) * 1000) / 10 : 0,

    is_business_day: isWorkday(todayDate),
    days_until_month_end: daysRemaining,
    week_of_month: Math.ceil(day / 7),

    today_events: todayEvents,
    upcoming_events: upcomingEvents,
    next_event: nextEvent,
  }
}
