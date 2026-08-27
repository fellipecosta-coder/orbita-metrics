"use client"

// Strip horizontal acima do HubOrbita na view "Cockpit" (default de /comercial).
// Padrão dashboard-v2: KPIs inline com separadores verticais, sem boxes.
// Complementa a strip nativa do HubOrbita (Agendamentos/Vendas/Leads/MQLs)
// com Meta MTD, Run-rate e Top Closer.

import type { DashboardData } from "@/lib/types"
import { fmt, fmtNum } from "@/lib/format"

function pctStr(value: number) {
  return `${Math.round(value * 10) / 10}%`
}

export function CockpitStrip({ data }: { data: DashboardData }) {
  const { kpis, metas, meta_diaria } = data

  const fatRealizado = kpis.faturamento
  const fatMeta = metas.faturamento
  const fatPct = metas.pct_faturamento ?? 0
  const fatFalta = Math.max(0, fatMeta - fatRealizado)

  const dias = meta_diaria.dias_restantes || 0
  const runRate = dias > 0 ? fatFalta / dias : 0

  const paceStatus = (data as DashboardData & { pace_status?: string }).pace_status || "no_data"
  const paceRatio = (data as DashboardData & { pace_ratio?: number }).pace_ratio || 0

  const paceLabel =
    paceStatus === "ahead" ? "Adiantado"
    : paceStatus === "on_track" ? "No ritmo"
    : paceStatus === "behind" ? "Atrasado"
    : paceStatus === "critical" ? "Crítico"
    : "—"

  const paceColor =
    paceStatus === "ahead" ? "text-emerald-300"
    : paceStatus === "behind" ? "text-amber-300"
    : paceStatus === "critical" ? "text-rose-300"
    : "text-zinc-100"

  const fatColor =
    fatPct >= 100 ? "text-emerald-300"
    : fatPct >= 70 ? "text-zinc-100"
    : "text-amber-300"

  const topCloser = data.closers[0]?.name ?? "—"
  const topCloserVendas = data.closers[0]?.vendas ?? 0

  return (
    <div className="border-b border-white/[0.06] px-8 py-3">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-[12px] tabular-nums">
        <Item
          label="Meta MTD"
          value={<span className={fatColor}>{fmt(fatRealizado)}</span>}
          sub={`${pctStr(fatPct)} de ${fmt(fatMeta)}`}
        />
        <Divider />
        <Item
          label="Run-rate"
          value={runRate > 0 ? fmt(runRate) : "—"}
          sub={dias > 0 ? `por dia útil · ${dias} restantes` : "—"}
        />
        <Divider />
        <Item
          label="Pace"
          value={<span className={paceColor}>{paceLabel}</span>}
          sub={paceRatio !== 0 ? `${paceRatio > 0 ? "+" : ""}${pctStr(paceRatio * 100)} vs esperado` : "—"}
        />
        <Divider />
        <Item
          label="Top closer"
          value={topCloser}
          sub={`${fmtNum(topCloserVendas)} vendas no período`}
        />
      </div>
    </div>
  )
}

function Divider() {
  return <div className="h-7 w-px bg-white/[0.06]" />
}

function Item({
  label, value, sub,
}: {
  label: string
  value: React.ReactNode
  sub?: string
}) {
  return (
    <div className="leading-tight">
      <div className="text-[10px] uppercase tracking-[0.15em] text-zinc-500">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold text-zinc-100">{value}</div>
      {sub && <div className="mt-0.5 text-[10px] text-zinc-500">{sub}</div>}
    </div>
  )
}
