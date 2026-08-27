"use client"

// Snapshot da operação no empty state do chat. KPIs MTD ao vivo
// (faturamento, cash, ops, meta%). Consulta /api/aquisicao_global.

import { useEffect, useState } from "react"
import { TrendingUp, TrendingDown, Minus } from "lucide-react"

interface Snapshot {
  total: number
  cash_collected: number
  meta: number | null
  meta_pct: number | null
  delta_pct: number | null
  dias_restantes: number | null
}

function fmtBRLcompact(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000)}k`
  return `R$ ${v.toFixed(0)}`
}

export function OperationSnapshot() {
  const [data, setData] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/aquisicao_global?periodo=mtd")
        if (r.ok) {
          const j = await r.json()
          if (j && typeof j === "object" && !j.error) {
            setData({
              total: j.total ?? 0,
              cash_collected: j.cash_collected ?? 0,
              meta: j.meta ?? null,
              meta_pct: j.meta_pct ?? null,
              delta_pct: j.delta_pct ?? null,
              dias_restantes: j.dias_restantes ?? null,
            })
          }
        }
      } catch { /* silent */ }
      setLoading(false)
    })()
  }, [])

  if (loading || !data) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[58px] animate-pulse rounded-lg border border-white/[0.04] bg-white/[0.015]"
          />
        ))}
      </div>
    )
  }

  const deltaIcon = data.delta_pct === null
    ? Minus
    : data.delta_pct > 0.01
      ? TrendingUp
      : data.delta_pct < -0.01
        ? TrendingDown
        : Minus
  const DeltaIcon = deltaIcon
  const deltaColor =
    data.delta_pct === null ? "text-zinc-600"
    : data.delta_pct > 0.01 ? "text-emerald-400"
    : data.delta_pct < -0.01 ? "text-rose-400"
    : "text-zinc-500"
  const metaColor =
    data.meta_pct === null ? "text-zinc-300"
    : data.meta_pct >= 1 ? "text-emerald-300"
    : data.meta_pct >= 0.7 ? "text-amber-300"
    : "text-rose-300"

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Cell
        label="Faturamento MTD"
        value={fmtBRLcompact(data.total)}
        sub={
          data.delta_pct !== null ? (
            <span className={`inline-flex items-center gap-0.5 ${deltaColor}`}>
              <DeltaIcon className="h-2.5 w-2.5" />
              {data.delta_pct > 0 ? "+" : ""}
              {(data.delta_pct * 100).toFixed(1)}% vs anterior
            </span>
          ) : (
            "—"
          )
        }
      />
      <Cell
        label="Cash Collected"
        value={fmtBRLcompact(data.cash_collected)}
        sub={
          data.total > 0
            ? `${((data.cash_collected / data.total) * 100).toFixed(0)}% do fat.`
            : "—"
        }
      />
      <Cell
        label="Meta"
        value={
          data.meta_pct !== null ? (
            <span className={metaColor}>{(data.meta_pct * 100).toFixed(0)}%</span>
          ) : "—"
        }
        sub={data.meta ? fmtBRLcompact(data.meta) : "sem meta"}
      />
      <Cell
        label="Tempo restante"
        value={data.dias_restantes !== null ? `${data.dias_restantes}d` : "—"}
        sub="dias úteis no mês"
      />
    </div>
  )
}

function Cell({
  label,
  value,
  sub,
}: {
  label: string
  value: React.ReactNode
  sub?: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
      <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
        {label}
      </div>
      <div className="mt-1 text-[16px] font-bold tracking-tight tabular-nums text-zinc-100">
        {value}
      </div>
      {sub && <div className="text-[10px] tabular-nums text-zinc-500">{sub}</div>}
    </div>
  )
}
