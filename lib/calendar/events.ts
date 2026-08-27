// Catálogo de datas comemorativas e eventos relevantes para o Brasil / setor educacional.
// Inclui: feriados nacionais, marketing, setor educacional, economia.
// Fonte única — sem duplicação com holidays.ts (feriados já tratados lá).

import { getHolidaysForYear, isHoliday } from "./holidays"

export type EventType = "holiday" | "commemorative" | "educational" | "commercial" | "economic"
export type EventRelevance = "high" | "medium" | "low"

export interface CalendarEvent {
  date: string            // "YYYY-MM-DD"
  name: string
  emoji: string
  type: EventType
  relevance: EventRelevance
  days_away: number       // 0 = hoje, negativo = passado
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function nthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): Date {
  // n=1 → primeiro, n=2 → segundo, n=-1 → último
  if (n > 0) {
    const first = new Date(year, month - 1, 1)
    const diff = (weekday - first.getDay() + 7) % 7
    return new Date(year, month - 1, 1 + diff + (n - 1) * 7)
  } else {
    const last = new Date(year, month, 0)
    const diff = (last.getDay() - weekday + 7) % 7
    return new Date(year, month - 1, last.getDate() - diff + (n + 1) * 7)
  }
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function mmdd(month: number, day: number): (year: number) => string {
  return (year) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

// ── Catálogo de eventos fixos (dia/mês) ──────────────────────────────────────

type FixedEvent = {
  mmdd: (y: number) => string
  name: string
  emoji: string
  type: EventType
  relevance: EventRelevance
}

const FIXED_EVENTS: FixedEvent[] = [
  // Janeiro
  { mmdd: mmdd(1, 1),   name: "Ano Novo",                     emoji: "🎆", type: "holiday",       relevance: "high" },
  // Fevereiro
  { mmdd: mmdd(2, 9),   name: "Início temporada de matrículas",emoji: "📋", type: "educational",   relevance: "high" },
  { mmdd: mmdd(2, 12),  name: "Dia de São Valentim",           emoji: "💌", type: "commemorative", relevance: "low" },
  // Março
  { mmdd: mmdd(3, 8),   name: "Dia Internacional da Mulher",   emoji: "🌸", type: "commemorative", relevance: "medium" },
  // Abril
  { mmdd: mmdd(4, 21),  name: "Tiradentes",                    emoji: "🇧🇷", type: "holiday",       relevance: "high" },
  { mmdd: mmdd(4, 23),  name: "Dia do Livro",                  emoji: "📚", type: "educational",   relevance: "medium" },
  // Maio
  { mmdd: mmdd(5, 1),   name: "Dia do Trabalho",               emoji: "🔧", type: "holiday",       relevance: "high" },
  // Junho
  { mmdd: mmdd(6, 12),  name: "Dia dos Namorados",             emoji: "❤️",  type: "commemorative", relevance: "high" },
  { mmdd: mmdd(6, 1),   name: "Início Festa Junina",           emoji: "🎉", type: "commemorative", relevance: "medium" },
  // Agosto
  { mmdd: mmdd(8, 11),  name: "Dia do Estudante",              emoji: "🎓", type: "educational",   relevance: "high" },
  // Setembro
  { mmdd: mmdd(9, 7),   name: "Independência do Brasil",       emoji: "🇧🇷", type: "holiday",       relevance: "high" },
  // Outubro
  { mmdd: mmdd(10, 12), name: "Dia das Crianças",              emoji: "🎈", type: "commemorative", relevance: "high" },
  { mmdd: mmdd(10, 15), name: "Dia do Professor",              emoji: "🍎", type: "educational",   relevance: "high" },
  { mmdd: mmdd(10, 31), name: "Halloween",                     emoji: "🎃", type: "commemorative", relevance: "low" },
  // Novembro
  { mmdd: mmdd(11, 2),  name: "Finados",                       emoji: "🕯️",  type: "holiday",       relevance: "high" },
  { mmdd: mmdd(11, 15), name: "Proclamação da República",      emoji: "🇧🇷", type: "holiday",       relevance: "high" },
  { mmdd: mmdd(11, 20), name: "Dia da Consciência Negra",      emoji: "✊",  type: "holiday",       relevance: "high" },
  // Dezembro
  { mmdd: mmdd(12, 25), name: "Natal",                         emoji: "🎄", type: "holiday",       relevance: "high" },
  { mmdd: mmdd(12, 31), name: "Réveillon",                     emoji: "🎆", type: "commemorative", relevance: "high" },
]

// ── Eventos móveis (calculados por ano) ───────────────────────────────────────

function mobileEventsForYear(year: number): Array<{ date: string; name: string; emoji: string; type: EventType; relevance: EventRelevance }> {
  const easter = easterDate(year)
  const easterFmt = fmt(easter)

  const mothers = nthWeekdayOfMonth(year, 5, 0, 2)    // 2º domingo de maio
  const fathers = nthWeekdayOfMonth(year, 8, 0, 2)    // 2º domingo de agosto
  const blackFriday = nthWeekdayOfMonth(year, 11, 5, 4) // 4ª sexta de novembro

  // Carnaval: segunda e terça antes da Quarta-feira de Cinzas (páscoa - 47/46)
  const carnavalSeg = new Date(easter); carnavalSeg.setDate(easter.getDate() - 48)
  const carnavalTer = new Date(easter); carnavalTer.setDate(easter.getDate() - 47)

  // ENEM: geralmente 1º e 2º domingo de novembro — estimativa
  const enem1 = nthWeekdayOfMonth(year, 11, 0, 1)
  const enem2 = nthWeekdayOfMonth(year, 11, 0, 2)

  // Início do ano letivo: primeira segunda-feira de fevereiro
  const anoLetivo = nthWeekdayOfMonth(year, 2, 1, 1)

  // Férias de julho: 1º e 31
  const ferJul1 = `${year}-07-01`
  const ferJul31 = `${year}-07-31`

  return [
    { date: fmt(carnavalSeg), name: "Carnaval (segunda)",    emoji: "🎭", type: "holiday",       relevance: "high" },
    { date: fmt(carnavalTer), name: "Carnaval (terça)",      emoji: "🎭", type: "holiday",       relevance: "high" },
    { date: easterFmt,        name: "Páscoa",                emoji: "🐣", type: "holiday",       relevance: "high" },
    { date: fmt(mothers),     name: "Dia das Mães",          emoji: "💐", type: "commemorative", relevance: "high" },
    { date: fmt(fathers),     name: "Dia dos Pais",          emoji: "👔", type: "commemorative", relevance: "high" },
    { date: fmt(blackFriday), name: "Black Friday",          emoji: "🛍️", type: "commercial",    relevance: "high" },
    { date: fmt(enem1),       name: "ENEM — 1ª fase (est.)", emoji: "📝", type: "educational",   relevance: "high" },
    { date: fmt(enem2),       name: "ENEM — 2ª fase (est.)", emoji: "📝", type: "educational",   relevance: "high" },
    { date: fmt(anoLetivo),   name: "Início do ano letivo",  emoji: "🏫", type: "educational",   relevance: "medium" },
    { date: ferJul1,          name: "Início das férias de julho", emoji: "☀️", type: "educational", relevance: "medium" },
    { date: ferJul31,         name: "Fim das férias de julho",    emoji: "📚", type: "educational", relevance: "medium" },
  ]
}

// Algoritmo de Páscoa (duplicado aqui para evitar import circular)
function easterDate(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}

// ── API pública ───────────────────────────────────────────────────────────────

const _eventCache = new Map<number, Array<{ date: string; name: string; emoji: string; type: EventType; relevance: EventRelevance }>>()

function allEventsForYear(year: number) {
  if (_eventCache.has(year)) return _eventCache.get(year)!
  const fixed = FIXED_EVENTS.map((e) => ({ date: e.mmdd(year), name: e.name, emoji: e.emoji, type: e.type, relevance: e.relevance }))
  const mobile = mobileEventsForYear(year)
  const all = [...fixed, ...mobile].sort((a, b) => a.date.localeCompare(b.date))
  _eventCache.set(year, all)
  return all
}

/**
 * Retorna eventos dentro de uma janela de datas [from, to] (inclusive, "YYYY-MM-DD").
 * Cada evento recebe `days_away` relativo a `today`.
 */
export function getEventsInRange(today: string, from: string, to: string): CalendarEvent[] {
  const fromY = parseInt(from.slice(0, 4))
  const toY = parseInt(to.slice(0, 4))
  const todayMs = new Date(today).getTime()

  const results: CalendarEvent[] = []
  for (let y = fromY; y <= toY; y++) {
    for (const ev of allEventsForYear(y)) {
      if (ev.date >= from && ev.date <= to) {
        const daysAway = Math.round((new Date(ev.date).getTime() - todayMs) / 86_400_000)
        results.push({ ...ev, days_away: daysAway })
      }
    }
  }
  return results
}

/**
 * Retorna eventos de hoje + próximos `windowDays` dias (padrão 21).
 */
export function getUpcomingEvents(today: string, windowDays = 21): CalendarEvent[] {
  const to = new Date(new Date(today).getTime() + windowDays * 86_400_000).toISOString().slice(0, 10)
  return getEventsInRange(today, today, to)
}
