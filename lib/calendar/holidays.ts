// Feriados nacionais brasileiros — 2025, 2026, 2027.
// Datas fixas + datas móveis (Carnaval/Páscoa/Corpus Christi calculadas).
// Fonte: Lei 9.093/1995 + Emenda Constitucional 90/2023 (Consciência Negra).

// Páscoa (algoritmo de Meeus/Jones/Butcher)
function easter(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function holidaysForYear(year: number): Set<string> {
  const pasc = easter(year)
  const corpus = addDays(pasc, 60)
  const sexta = addDays(pasc, -2)

  // Carnaval: segunda e terça antes da Quarta-feira de Cinzas (pasc - 47 e pasc - 46)
  const carnavalSeg = addDays(pasc, -48)
  const carnavalTer = addDays(pasc, -47)

  const dates = [
    `${year}-01-01`, // Confraternização Universal
    fmt(carnavalSeg), // Carnaval — segunda
    fmt(carnavalTer), // Carnaval — terça
    fmt(sexta),       // Sexta-feira Santa
    `${year}-04-21`, // Tiradentes
    `${year}-05-01`, // Dia do Trabalho
    fmt(corpus),      // Corpus Christi
    `${year}-09-07`, // Independência
    `${year}-10-12`, // Nossa Senhora Aparecida
    `${year}-11-02`, // Finados
    `${year}-11-15`, // Proclamação da República
    `${year}-11-20`, // Consciência Negra
    `${year}-12-25`, // Natal
  ]

  return new Set(dates)
}

// Cache para evitar recalcular a cada chamada
const _cache = new Map<number, Set<string>>()

export function getHolidaysForYear(year: number): Set<string> {
  if (!_cache.has(year)) _cache.set(year, holidaysForYear(year))
  return _cache.get(year)!
}

export function isHoliday(date: Date): boolean {
  const key = date.toISOString().slice(0, 10)
  return getHolidaysForYear(date.getFullYear()).has(key)
}
