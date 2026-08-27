"use client"

// Executive KPI band — Camada topo do Hub (ref: Órbita METRICS (1)/lib/model-hub.jsx).
// 5 stats numa única faixa: Receita consolidada · Novos clientes · Ticket médio · ROAS · Recorrência.
// Cada stat com count-up + sparkline + delta. Degrada gracioso (—) se o dado faltar.

import { useEffect, useState } from "react"
import { useCounter } from "@/hooks/use-counter"
import { InlineSparkline } from "@/components/comercial/inline-sparkline"

interface ComercialSummary {
  faturamento?: number
  volume_vendas?: number
  sparklines?: { faturamento?: number[]; vendas?: number[] }
}
interface MarketingSummary {
  roas?: number | null
  sparklines?: { investimento?: number[] }
}
interface ProdutoSummary {
  recorrencia_pct?: number | null
  churn_rate?: number | null
}
interface HubSummary {
  comercial?: ComercialSummary
  marketing?: MarketingSummary
  produto?: ProdutoSummary
}

interface StatDef {
  label: string
  value: number | null
  render: (v: number) => string
  spark?: number[]
  sparkColor?: string
}

function Stat({ def, last }: { def: StatDef; last?: boolean }) {
  const animated = useCounter(def.value ?? 0)
  return (
    <div
      className="flex-1 px-5"
      style={{ borderRight: last ? "none" : "1px solid rgba(255,255,255,0.06)" }}
    >
      <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
        {def.label}
      </div>
      <div className="mt-2 flex items-end justify-between gap-2.5">
        <div className="text-[25px] font-bold tracking-[-0.03em] tabular-nums text-zinc-50">
          {def.value === null ? "—" : def.render(animated)}
        </div>
        {def.spark && def.spark.length > 1 && (
          <InlineSparkline data={def.spark} width={56} height={26} color={def.sparkColor ?? "#71717a"} />
        )}
      </div>
    </div>
  )
}

export function ExecutiveKpiBand() {
  const [data, setData] = useState<HubSummary | null>(null)

  useEffect(() => {
    fetch("/api/hub_summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: HubSummary | null) => setData(j))
      .catch(() => {})
  }, [])

  const c = data?.comercial
  const m = data?.marketing
  const p = data?.produto

  const faturamento = c?.faturamento ?? null
  const novosClientes = c?.volume_vendas ?? null
  const ticket =
    faturamento && novosClientes && novosClientes > 0 ? faturamento / novosClientes : null
  const roas = m?.roas ?? null
  const recorrencia = p?.recorrencia_pct ?? null

  const stats: StatDef[] = [
    {
      label: "Receita consolidada",
      value: faturamento,
      render: (v) => `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`,
      spark: c?.sparklines?.faturamento,
      sparkColor: "#a1a1aa",
    },
    {
      label: "Novos clientes",
      value: novosClientes,
      render: (v) => Math.round(v).toString(),
      spark: c?.sparklines?.vendas,
    },
    {
      label: "Ticket médio",
      value: ticket,
      render: (v) => `R$ ${(v / 1000).toFixed(1).replace(".", ",")}k`,
    },
    {
      label: "ROAS",
      value: roas,
      render: (v) => `${v.toFixed(1).replace(".", ",")}x`,
      spark: m?.sparklines?.investimento,
      sparkColor: "#22c55e",
    },
    {
      label: "Recorrência",
      value: recorrencia,
      render: (v) => `${Math.round(v)}%`,
      sparkColor: "#0ea5e9",
    },
  ]

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.03] to-white/[0.01] py-5">
      <div className="flex flex-wrap gap-y-4 md:flex-nowrap">
        {stats.map((s, i) => (
          <Stat key={s.label} def={s} last={i === stats.length - 1} />
        ))}
      </div>
    </div>
  )
}
