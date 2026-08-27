"use client"

// Gráfico diário comercial — vendas (qtd) × faturamento (R$) por dia.
// Análogo ao "Investimento × Leads" do /marketing.
// Fonte: /api/comercial_daily (nossa supabase, alinhado com /aquisicao-global).

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { Info } from "lucide-react"
import { fmtDateDay } from "@/lib/format"

const ChatChart = dynamic(
  () => import("@/components/chat/chat-chart").then((m) => ({ default: m.ChatChart })),
  { ssr: false }
)

interface DailyPoint {
  dia: string
  vendas: number
  receita: number
  faturamento: number
  agendamentos: number
}

interface ApiResp {
  period: { start: string; end: string }
  totais: {
    vendas: number
    cash_collected: number
    faturamento: number
    agendamentos: number
  }
  daily: DailyPoint[]
}

const fmtDate = fmtDateDay

export function ComercialDailyChart({ periodo = "mtd" }: { periodo?: string }) {
  const [data, setData] = useState<ApiResp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    (async () => {
      setLoading(true); setError(null)
      try {
        const r = await fetch(`/api/comercial_daily?periodo=${periodo}`)
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || "erro")
        setData(j)
      } catch (e) {
        setError(e instanceof Error ? e.message : "erro")
      } finally {
        setLoading(false)
      }
    })()
  }, [periodo])

  if (loading) {
    return (
      <div className="my-3 h-[260px] animate-pulse rounded-lg border border-white/[0.04] bg-white/[0.015]" />
    )
  }

  if (error || !data || data.daily.length === 0) {
    return null  // silencioso — não polui a UI se não tem dados
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          Faturamento × vendas por dia
        </h3>
        <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[9.5px] uppercase tracking-wide text-zinc-500">
          <Info className="h-2.5 w-2.5" />
          fonte: hub local
        </span>
      </div>
      <ChatChart
        spec={{
          type: "line",
          data: data.daily.map((d) => ({
            name: fmtDate(d.dia),
            value: d.faturamento,
            faturamento: d.faturamento,
            vendas: d.vendas,
          })),
          format: "currency_compact",
          accent: "cyan",
          value_keys: ["faturamento", "vendas"],
        }}
      />
    </div>
  )
}
