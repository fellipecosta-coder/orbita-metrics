"use client"

/**
 * Hook que consome /api/v2/temporal/drill — operações atômicas de um bucket.
 */

import { useEffect, useState } from "react"
import type { Categoria, Natureza } from "@/lib/types/categoria"
import type { Grao } from "./use-temporal-series"

interface Operacao {
  data: string | null
  closer: string
  produto: string
  tipo_venda: string
  categoria: Categoria | "Outros"
  natureza: Natureza | "Outros"
  montante: number
  receita: number
}

export interface TemporalDrillResp {
  grao: Grao | null
  bucket: string | null
  janela: { inicio: string; fim: string }
  categoria: Categoria | "Outros" | null
  natureza: Natureza | "Outros" | null
  closer: string | null
  produto: string | null
  resumo: { qtd: number; montante: number; receita: number }
  by_closer: Array<{ closer: string; qtd: number; montante: number }>
  by_produto: Array<{ produto: string; qtd: number; montante: number }>
  operacoes: Operacao[]
  limit: number
  truncated: boolean
}

interface Opts {
  /** Modo bucket (grao + bucket). Alternativa exclusiva ao modo janela. */
  grao?: Grao
  bucket?: string | null
  /** Modo janela direta (inicio + fim). Alternativa ao bucket. */
  inicio?: string | null
  fim?: string | null
  categoria?: string | null
  natureza?: string | null
  closer?: string | null
  produto?: string | null
  includePendente?: boolean
  limit?: number
  enabled?: boolean
}

export function useTemporalDrill({
  grao,
  bucket,
  inicio,
  fim,
  categoria,
  natureza,
  closer,
  produto,
  includePendente = false,
  limit = 100,
  enabled = true,
}: Opts) {
  const [data, setData] = useState<TemporalDrillResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const hasBucket = grao && bucket
    const hasWindow = inicio && fim
    if (!enabled || (!hasBucket && !hasWindow)) {
      setData(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({
      include_pendente: includePendente ? "true" : "false",
      limit: String(limit),
    })
    if (hasBucket) {
      params.set("grao", grao!)
      params.set("bucket", bucket!)
    } else {
      params.set("inicio", inicio!)
      params.set("fim", fim!)
    }
    if (categoria) params.set("categoria", categoria)
    if (natureza) params.set("natureza", natureza)
    if (closer) params.set("closer", closer)
    if (produto) params.set("produto", produto)

    fetch(`/api/v2/temporal/drill?${params}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<TemporalDrillResp>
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
  }, [grao, bucket, inicio, fim, categoria, natureza, closer, produto, includePendente, limit, enabled])

  return { data, loading, error }
}
