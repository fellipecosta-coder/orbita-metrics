"use client"

/**
 * Hook que consome /api/v2/temporal/series — motor de recortes multi-grão (spec §12).
 */

import { useEffect, useState } from "react"
import type { Categoria, Natureza } from "@/lib/types/categoria"

export type Grao = "dia" | "semana" | "mes" | "trimestre" | "semestre" | "ano"

interface BucketRow {
  bucket: string
  bucket_date: string | null
  qtd: number
  montante: number
  receita: number
  categoria?: Categoria | "Outros"
  natureza?: Natureza | "Outros"
  closer?: string
  produto?: string
}

interface Totais {
  montante: number
  receita: number
  qtd: number
}

export interface TemporalSeriesResp {
  grao: Grao
  dims: string[]
  janelas: {
    atual: { inicio: string; fim: string }
    anterior: { inicio: string; fim: string }
    yoy: { inicio: string; fim: string }
  }
  atual: BucketRow[]
  anterior: BucketRow[]
  yoy: BucketRow[]
  totais: { atual: Totais; anterior: Totais; yoy: Totais }
  deltas: { vs_anterior_pct: number | null; vs_yoy_pct: number | null }
  include_pendente: boolean
}

interface UseTemporalSeriesOpts {
  grao?: Grao
  atalho?: string
  inicio?: string
  fim?: string
  dims?: string
  includePendente?: boolean
  enabled?: boolean
}

export function useTemporalSeries(opts: UseTemporalSeriesOpts = {}): {
  data: TemporalSeriesResp | null
  loading: boolean
  error: string | null
} {
  const {
    grao = "mes",
    atalho,
    inicio,
    fim,
    dims = "categoria,natureza",
    includePendente = false,
    enabled = true,
  } = opts
  const [data, setData] = useState<TemporalSeriesResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) {
      setData(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    const params = new URLSearchParams()
    params.set("grao", grao)
    if (atalho) params.set("atalho", atalho)
    if (inicio) params.set("inicio", inicio)
    if (fim) params.set("fim", fim)
    if (dims) params.set("dims", dims)
    params.set("include_pendente", includePendente ? "true" : "false")

    fetch(`/api/v2/temporal/series?${params}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<TemporalSeriesResp>
      })
      .then((j) => {
        if (!cancelled) setData(j)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Erro de rede")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [grao, atalho, inicio, fim, dims, includePendente, enabled])

  return { data, loading, error }
}
