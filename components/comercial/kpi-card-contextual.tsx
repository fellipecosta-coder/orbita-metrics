"use client"

import { Card, CardContent } from "@/components/ui/card"
import { ResponsiveContainer, AreaChart, Area } from "recharts"
import { useCounter } from "@/hooks/use-counter"
import { fmt, fmtNum } from "@/lib/format"

interface Props {
  label: string
  value: string
  /** Raw numeric value for counter animation */
  rawValue?: number
  /** true = format as BRL currency */
  isCurrency?: boolean
  /** Δ MoM MTD — null = sem base */
  delta: number | null | undefined
  /** % da meta atingida */
  pctMeta?: number
  /** Meta label */
  metaLabel?: string
  /** Sparkline 30d */
  sparkline?: number[]
}

function Sparkline({ data }: { data: number[] }) {
  if (!data.length) return null
  const pts = data.map((v, i) => ({ v, i }))
  return (
    <div className="absolute bottom-0 left-0 right-0 h-10 opacity-[0.08]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={pts} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <Area type="monotone" dataKey="v" stroke="#52525b" strokeWidth={1}
            fill="#27272a" fillOpacity={0.6} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

function AnimatedValue({ rawValue, isCurrency, fallback }: { rawValue?: number; isCurrency?: boolean; fallback: string }) {
  const animated = useCounter(rawValue ?? 0)
  if (rawValue === undefined) return <>{fallback}</>
  return <>{isCurrency ? fmt(animated) : fmtNum(animated)}</>
}

function DeltaBadge({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return null
  const pct = Math.round(value * 100)
  if (pct === 0) return <span className="text-[10px] text-muted-foreground">0% MoM</span>
  const isUp = pct > 0
  return (
    <span className={`text-[10px] font-medium ${isUp ? "text-signal-success" : "text-signal-danger"}`}>
      {isUp ? "↑" : "↓"} {Math.abs(pct)}% MoM
    </span>
  )
}

function MetaBadge({ pct }: { pct?: number }) {
  if (pct === undefined) return null
  const color = pct >= 100 ? "text-signal-success" : pct >= 70 ? "text-signal-warning" : "text-signal-danger"
  return <span className={`text-[10px] ${color}`}>{pct}% da meta</span>
}

export function KPICardContextual({ label, value, rawValue, isCurrency, delta, pctMeta, sparkline }: Props) {
  return (
    <Card className="relative overflow-hidden card-hover">
      <CardContent className="p-4 relative z-10">
        <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground mb-1.5 font-medium">{label}</p>
        <p className="text-2xl font-bold font-heading tracking-tight tabular-nums">
          <AnimatedValue rawValue={rawValue} isCurrency={isCurrency} fallback={value} />
        </p>
        <div className="flex flex-col gap-0.5 mt-1">
          <DeltaBadge value={delta} />
          <MetaBadge pct={pctMeta} />
        </div>
      </CardContent>
      {sparkline && <Sparkline data={sparkline} />}
    </Card>
  )
}
