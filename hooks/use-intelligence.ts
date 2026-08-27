"use client"

import { useState, useEffect, useCallback } from "react"
import type { IntelligenceData } from "@/lib/types"

export function useIntelligence(year: number, month: number) {
  const [data, setData] = useState<IntelligenceData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/intelligence_data?year=${year}&month=${month}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ct = res.headers.get("content-type") || ""
      if (!ct.includes("json")) throw new Error("Resposta nao e JSON")
      const json = await res.json()
      if (!json.available) {
        setData(null)
        setError("Dados de inteligencia indisponiveis")
      } else {
        setData(json)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar inteligencia")
    } finally {
      setLoading(false)
    }
  }, [year, month])

  useEffect(() => { fetchData() }, [fetchData])

  return { data, loading, error, refetch: fetchData }
}
