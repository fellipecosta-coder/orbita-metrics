"use client"

import { useCallback, useEffect, useState } from "react"
import type { ReceitaLivePayload } from "@/lib/types/receita"

const REFRESH_MS = 5 * 60 * 1000  // 5min — bate com TTL de cache do endpoint

export interface UseReceitaLive {
  data: ReceitaLivePayload | null
  loading: boolean
  error: string | null
  lastFetched: Date | null
  refetch: () => Promise<void>
}

export function useReceitaLive(): UseReceitaLive {
  const [data, setData] = useState<ReceitaLivePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastFetched, setLastFetched] = useState<Date | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/v2/receita-live`, { cache: "no-store" })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ct = res.headers.get("content-type") || ""
      if (!ct.includes("json")) throw new Error("Resposta não é JSON")
      const json = (await res.json()) as ReceitaLivePayload
      setData(json)
      setLastFetched(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar receita")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
    const id = setInterval(fetchData, REFRESH_MS)
    return () => clearInterval(id)
  }, [fetchData])

  return { data, loading, error, lastFetched, refetch: fetchData }
}
