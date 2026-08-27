"use client"

import { useState, useEffect, useCallback } from "react"
import * as Sentry from "@sentry/nextjs"
import type { DashboardData } from "@/lib/types"

// Faturamento === 0 em horário comercial de dia útil = anomalia.
// Só dispara para o recorte do mês/dia corrente (não para queries históricas).
function alertaFaturamentoZerado(json: DashboardData | null, filters: Filters) {
  const fat = json?.kpis?.faturamento
  if (fat !== 0) return
  const agora = new Date()
  if (filters.year !== agora.getFullYear()) return
  if (filters.period === "month" && filters.month !== agora.getMonth() + 1) return
  const dow = agora.getDay()
  const eDiaUtil = dow >= 1 && dow <= 5
  const horaAtual = agora.getHours()
  if (!eDiaUtil || horaAtual < 12 || horaAtual > 22) return
  Sentry.captureMessage(
    "Alerta Crítico: API retornou faturamento acumulado igual a zero.",
    "fatal",
  )
}

export type PeriodFilter =
  | "today" | "yesterday"
  | "this_week" | "last_week"
  | "month" | "last_month"
  | "quarter" | "last_quarter"
  | "semester" | "ytd"

export interface Filters {
  period: PeriodFilter
  year: number
  quarter: string
  month: number
  semester: number
  sdr: string
  closer: string
  product: string
}

const now = new Date()

export const defaultFilters: Filters = {
  period: "month",
  year: now.getFullYear(),
  quarter: `Q${Math.ceil((now.getMonth() + 1) / 3)}`,
  month: now.getMonth() + 1,
  semester: now.getMonth() < 6 ? 1 : 2,
  sdr: "",
  closer: "",
  product: "",
}

export function useDashboard() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [filters, setFilters] = useState<Filters>(defaultFilters)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      params.set("period", filters.period)
      params.set("year", String(filters.year))
      if (filters.period === "quarter") params.set("quarter", filters.quarter)
      if (filters.period === "month") params.set("month", String(filters.month))
      if (filters.period === "semester") params.set("semester", String(filters.semester))
      if (filters.sdr) params.set("sdr", filters.sdr)
      if (filters.closer) params.set("closer", filters.closer)
      if (filters.product) params.set("product", filters.product)

      const res = await fetch(`/api/dashboard_data?${params}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ct = res.headers.get("content-type") || ""
      if (!ct.includes("json")) throw new Error("Resposta nao e JSON")
      const json = await res.json()
      setData(json)
      alertaFaturamentoZerado(json, filters)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar dados")
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => { fetchData() }, [fetchData])

  const updateFilter = useCallback((key: string, value: any) => {
    setFilters(prev => ({ ...prev, [key]: value }))
  }, [])

  return { data, filters, loading, error, updateFilter, refetch: fetchData }
}
