// Unit tests do resolvedor de períodos (lib/metrics/periods.ts).
//
// Não toca rede, não precisa de Supabase — pode rodar offline.

import { describe, it, expect } from "vitest"
import { resolvePeriod, previousPeriod } from "@/lib/metrics/periods"

describe("resolvePeriod", () => {
  it("custom → usa start/end fornecidos", () => {
    const p = resolvePeriod("custom", "2026-01-01", "2026-01-31")
    expect(p).toEqual({ start: "2026-01-01", end: "2026-01-31" })
  })

  it("custom sem start_date lança", () => {
    expect(() => resolvePeriod("custom")).toThrowError(/start_date/)
  })

  it("last_7_days inclui 7 dias", () => {
    const p = resolvePeriod("last_7_days")
    const start = new Date(p.start + "T00:00:00Z")
    const end = new Date(p.end + "T00:00:00Z")
    const days = (end.getTime() - start.getTime()) / 86_400_000 + 1
    expect(days).toBe(7)
  })

  it("today: start = end", () => {
    const p = resolvePeriod("today")
    expect(p.start).toBe(p.end)
  })

  it("period > 365 dias lança", () => {
    expect(() =>
      resolvePeriod("custom", "2024-01-01", "2026-12-31")
    ).toThrowError(/excede 365 dias/)
  })

  it("period inválido lança", () => {
    // @ts-expect-error: testando runtime invariante
    expect(() => resolvePeriod("invalid_period")).toThrow()
  })
})

describe("previousPeriod", () => {
  it("janela espelhada imediatamente anterior", () => {
    const prev = previousPeriod("2026-05-04", "2026-05-08")
    // 5 dias antes de 2026-05-04 — termina em 2026-05-03, começa 5 dias antes (29/04)
    expect(prev.end).toBe("2026-05-03")
    expect(prev.start).toBe("2026-04-29")
  })

  it("single day previous", () => {
    const prev = previousPeriod("2026-05-10", "2026-05-10")
    expect(prev).toEqual({ start: "2026-05-09", end: "2026-05-09" })
  })
})
