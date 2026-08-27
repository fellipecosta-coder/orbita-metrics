"use client"

// Primitivos UI do módulo Reports — SL, KpiGrid, AlertList, CloserTable, ReportSection
// Porta exatamente os componentes do model-reports.jsx do protótipo CFO.

import { TrendingUp, TrendingDown } from "lucide-react"
import type { ReportKpi, ReportAlert, ReportCloser, ReportFunnelStep } from "./types"

function fmtK(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}

export function SL({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={`text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 ${className}`}>
      {children}
    </p>
  )
}

export function DeltaChip({ v, positiveGood = true }: { v: number | null; positiveGood?: boolean }) {
  if (v == null) return null
  const good = positiveGood ? v >= 0 : v <= 0
  const col = good ? "#22c55e" : "#f59e0b"
  const Icon = v >= 0 ? TrendingUp : TrendingDown
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums" style={{ color: col }}>
      <Icon className="h-3 w-3" />
      {v >= 0 ? "+" : ""}{v.toFixed(1).replace(".", ",")}
    </span>
  )
}

export function KpiGrid({ items }: { items: ReportKpi[] }) {
  return (
    <div
      className="mb-6 grid gap-3"
      style={{ gridTemplateColumns: `repeat(${Math.min(items.length, 6)}, 1fr)` }}
    >
      {items.map((k) => (
        <div
          key={k.l}
          className="rounded-2xl border border-white/[0.07] p-3.5"
          style={{
            background: "rgba(255,255,255,.022)",
            borderTopWidth: 2,
            borderTopColor: k.ok ? "rgba(34,197,94,.4)" : "rgba(251,146,60,.35)",
          }}
        >
          <SL>{k.l}</SL>
          <div className="mt-1.5 text-[18px] font-extrabold tabular-nums text-zinc-100">{k.v}</div>
          <div className="mt-1 flex items-center gap-2">
            <DeltaChip v={k.delta} />
            <span className="text-[10.5px] text-zinc-500">{k.sub}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

export function AlertList({ items }: { items: ReportAlert[] }) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((a, i) => (
        <div
          key={i}
          className="rounded-r-xl py-2.5 pl-4 pr-4 text-[12.5px] leading-relaxed text-zinc-300"
          style={{
            borderLeft: `2px solid ${a.color}88`,
            background: `${a.color}0c`,
          }}
        >
          {a.text}
        </div>
      ))}
    </div>
  )
}

export function CloserTable({ closers, compact = false }: { closers: ReportCloser[]; compact?: boolean }) {
  const maxFat = Math.max(...closers.map((c) => c.faturamento), 1)
  return (
    <table className="w-full border-collapse" style={{ fontSize: compact ? 12 : 12.5 }}>
      <thead>
        <tr className="border-b border-white/[0.07]">
          {["#", "Closer", "Faturamento", "Vendas", "% Meta"].map((h, i) => (
            <th
              key={h}
              className="text-[9px] font-bold uppercase tracking-[0.12em] text-zinc-500"
              style={{ padding: compact ? "6px 10px" : "8px 10px", textAlign: i > 1 ? "right" : "left" }}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {closers.map((c, i) => {
          const pctColor = c.pct_meta >= 100 ? "#22c55e" : c.pct_meta >= 80 ? "#f59e0b" : "#ef4444"
          return (
            <tr key={c.name} className="border-b border-white/[0.04] transition-colors hover:bg-white/[0.02]">
              <td className="font-mono text-[10px] text-zinc-600" style={{ padding: compact ? "6px 10px" : "8px 10px" }}>
                {String(i + 1).padStart(2, "0")}
              </td>
              <td className="font-semibold text-zinc-200" style={{ padding: compact ? "6px 10px" : "8px 10px" }}>
                {c.name}
              </td>
              <td className="text-right font-bold tabular-nums text-zinc-100" style={{ padding: compact ? "6px 10px" : "8px 10px" }}>
                {fmtK(c.faturamento)}
              </td>
              <td className="text-right tabular-nums text-zinc-400" style={{ padding: compact ? "6px 10px" : "8px 10px" }}>
                {c.vendas}v
              </td>
              <td className="text-right font-bold tabular-nums" style={{ padding: compact ? "6px 10px" : "8px 10px", color: pctColor }}>
                {c.pct_meta}%
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function ReportSection({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mb-7 break-inside-avoid">
      <div className="mb-3.5 flex items-center gap-2.5">
        <span className="font-mono text-[9.5px] font-bold tracking-[0.1em] text-zinc-600">
          {String(number).padStart(2, "0")}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">{title}</span>
        <div className="h-px flex-1 bg-white/[0.045]" />
      </div>
      {children}
    </section>
  )
}

export function FunnelList({ steps }: { steps: ReportFunnelStep[] }) {
  const max = steps[0]?.value || 1
  return (
    <div className="flex flex-col gap-1">
      {steps.map((s, i) => {
        const w = Math.max((s.value / max) * 100, 14)
        return (
          <div key={s.label}>
            {s.conv && (
              <div className="mb-1 text-center">
                <span className="font-mono text-[9.5px] font-semibold text-zinc-500">↓ {s.conv}</span>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <span className="w-24 text-right text-[11.5px] text-zinc-400">{s.label}</span>
              <div className="flex-1 h-6 overflow-hidden rounded-lg bg-white/[0.03]">
                <div
                  className="flex h-full items-center rounded-lg px-2.5"
                  style={{
                    width: `${w}%`,
                    background: i === steps.length - 1 ? "rgba(34,197,94,.55)" : "rgba(255,255,255,.15)",
                  }}
                >
                  <span className="font-mono text-[11px] font-bold text-white/90">
                    {s.value.toLocaleString("pt-BR")}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
