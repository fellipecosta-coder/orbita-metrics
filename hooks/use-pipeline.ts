"use client"

import { useState, useEffect, useCallback } from "react"
import type { PipelineOverview, OpportunityTracker, LeadStatus } from "@/lib/types"

function useFetchCluster<T>(year: number, month: number, cluster: string) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetch_ = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/zoho_pipeline?year=${year}&month=${month}&cluster=${cluster}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ct = res.headers.get("content-type") || ""
      if (!ct.includes("json")) throw new Error("Resposta nao e JSON")
      const json = await res.json()
      setData(json.available === false ? null : json)
      if (json.available === false) setError(json.reason || "Sem dados")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro")
    } finally {
      setLoading(false)
    }
  }, [year, month, cluster])

  useEffect(() => { fetch_() }, [fetch_])

  return { data, loading, error, refetch: fetch_ }
}

export function usePipeline(year: number, month: number) {
  const overview = useFetchCluster<PipelineOverview>(year, month, "overview")
  const opportunities = useFetchCluster<OpportunityTracker>(year, month, "opportunities")
  const leadStatus = useFetchCluster<LeadStatus>(year, month, "leads")

  return {
    overview: overview.data,
    opportunities: opportunities.data,
    leadStatus: leadStatus.data,
    loading: overview.loading || opportunities.loading || leadStatus.loading,
    error: overview.error || opportunities.error || leadStatus.error,
  }
}
