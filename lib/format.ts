function safe(n: number): number {
  return Number.isFinite(n) ? n : 0
}

export function fmt(n: number) {
  return safe(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 0 })
}

export function fmtNum(n: number) {
  return safe(n).toLocaleString("pt-BR")
}

export function fmtK(n: number) {
  const v = safe(n)
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `${(v / 1_000).toFixed(0)}k`
  return String(v)
}

export const MESES_PT_ABREV = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const

export const MESES_PT_FULL = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
] as const

export const DIAS_PT = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const

export const DIAS_PT_FULL = [
  "domingo", "segunda-feira", "terça-feira", "quarta-feira",
  "quinta-feira", "sexta-feira", "sábado",
] as const

/** Formata "2026-03-15" → "15 mar 26". Não usa Date (evita timezone shift). */
export function fmtDateShort(iso: string): string {
  if (!iso || iso.length < 10) return iso
  const [y, m, d] = iso.slice(0, 10).split("-")
  const idx = parseInt(m, 10) - 1
  if (idx < 0 || idx > 11) return iso
  return `${parseInt(d, 10)} ${MESES_PT_ABREV[idx]} ${y.slice(2)}`
}

/** "2026-03-15" → "15 mar" (sem ano — útil em séries diárias). */
export function fmtDateDay(iso: string): string {
  if (!iso || iso.length < 10) return iso
  const [, m, d] = iso.slice(0, 10).split("-")
  const idx = parseInt(m, 10) - 1
  if (idx < 0 || idx > 11) return iso
  return `${parseInt(d, 10)} ${MESES_PT_ABREV[idx]}`
}
