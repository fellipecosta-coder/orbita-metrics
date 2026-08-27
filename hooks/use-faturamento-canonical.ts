"use client"

/**
 * Hook que consome /api/v2/faturamento (camada canônica de pré-processamento).
 *
 * Retorna o faturamento bruto (Montante) do período recortado por:
 *   - Categoria (Aquisicao / Renovacao / Ascensao)
 *   - Natureza  (Novo / Recorrente)
 *
 * Por enquanto, só fetcha quando o filtro de período é "current month-to-date"
 * (period === "month" + ano/mês atuais). Outros recortes ficam fora do escopo
 * desta v0 — o endpoint /api/v2/faturamento ainda não aceita year/month
 * arbitrários, só PeriodKey relativo.
 *
 * Fonte: api/_lib/categorias.py — fonte única de verdade.
 */

import { useEffect, useState } from "react"
import type { Categoria, Natureza } from "@/lib/types/categoria"

type CategoriaBucket = {
  qtd: number
  montante: number
  receita: number
  montante_anterior?: number
  delta_pct?: number | null
}

type NaturezaBucket = {
  qtd: number
  montante: number
  receita: number
}

export interface FaturamentoCanonical {
  period: { start: string; end: string }
  previous_period: { start: string; end: string }
  include_pendente: boolean
  total: { montante: number; receita: number; qtd: number }
  categorias?: Record<Categoria, CategoriaBucket>
  natureza?: Record<Natureza, NaturezaBucket>
}

interface UseFaturamentoCanonicalOpts {
  /** Quando false, o hook nao faz fetch (ex: usuario olhando mes passado). */
  enabled?: boolean
  /** PeriodKey aceito pelo endpoint (mtd, this_month, etc.). Default 'mtd'. */
  periodo?: string
  /** Inclui contratos Pendente (CS — decisao #7). Default false. */
  includePendente?: boolean
}

export function useFaturamentoCanonical(
  opts: UseFaturamentoCanonicalOpts = {}
): { data: FaturamentoCanonical | null; loading: boolean; error: string | null } {
  const { enabled = true, periodo = "mtd", includePendente = false } = opts
  const [data, setData] = useState<FaturamentoCanonical | null>(null)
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

    const params = new URLSearchParams({
      periodo,
      lente: "ambas",
      include_pendente: includePendente ? "true" : "false",
    })
    fetch(`/api/v2/faturamento?${params}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<FaturamentoCanonical>
      })
      .then((j) => {
        if (!cancelled) setData(j)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Erro ao buscar faturamento canônico")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [enabled, periodo, includePendente])

  return { data, loading, error }
}
