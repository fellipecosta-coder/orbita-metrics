"use client"

import { useState, useEffect, useCallback } from "react"
import type { FunnelAnalysisData } from "@/lib/types"

export function useFunnelAnalysis(year: number, month: number) {
  const [data, setData] = useState<FunnelAnalysisData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        year: String(year),
        month: String(month),
        period: "month",
      })
      const res = await fetch(`/api/funnel_analysis?${params}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ct = res.headers.get("content-type") || ""
      if (!ct.includes("json")) throw new Error("Resposta nao e JSON")
      const json = await res.json()
      // Endpoint pode retornar {available:false,...} enquanto migração não termina
      if (json?.available === false) {
        setData(null)
        setError(json.reason || "Em manutenção")
        return
      }
      setData(json)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar analise de funil")
    } finally {
      setLoading(false)
    }
  }, [year, month])

  useEffect(() => { fetchData() }, [fetchData])

  return { data, loading, error, refetch: fetchData }
}
