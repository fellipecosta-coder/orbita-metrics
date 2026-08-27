"use client"

/**
 * Waterfall Chart — Meta → Gaps → Resultado
 * ──────────────────────────────────────────
 * Mostra: Meta total - Gap no-show - Gap perda - Gap pipeline = Resultado atual
 * Responde: "Por que nao batemos a meta?" em 3 segundos.
 *
 * Implementado com barras empilhadas (base invisivel + barra visivel).
 * Recharts nao tem waterfall nativo — simulamos com stacked bars.
 */

import { Card, CardContent } from "@/components/ui/card"
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, Cell, ReferenceLine,
} from "recharts"
import { fmt } from "@/lib/format"

interface Props {
  meta: number
  faturamento: number
  noShowLoss?: number
  lossReasons?: number
  label?: string
}

export function WaterfallChart({ meta, faturamento, noShowLoss = 0, lossReasons = 0, label }: Props) {
  if (meta <= 0) return null

  const gap = Math.max(meta - faturamento, 0)
  const gapPipeline = Math.max(gap - noShowLoss - lossReasons, 0)

  // Waterfall data: each bar has an invisible base + visible segment
  const data = [
    {
      name: "Meta",
      base: 0,
      value: meta,
      fill: "#a1a1aa",
    },
    {
      name: "Realizado",
      base: 0,
      value: faturamento,
      fill: faturamento >= meta * 0.95 ? "#16a34a" : faturamento >= meta * 0.7 ? "#ca8a04" : "#dc2626",
    },
    {
      name: "Gap Pipeline",
      base: faturamento,
      value: gapPipeline,
      fill: "#3f3f46",
    },
  ]

  // Add no-show and loss gaps if they have data
  if (noShowLoss > 0) {
    data.push({
      name: "Gap No-Show",
      base: faturamento + gapPipeline,
      value: noShowLoss,
      fill: "#dc2626",
    })
  }
  if (lossReasons > 0) {
    data.push({
      name: "Gap Perda",
      base: faturamento + gapPipeline + noShowLoss,
      value: lossReasons,
      fill: "#ca8a04",
    })
  }

  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-4">
          {label || "Decomposicao da Meta — Por que nao batemos?"}
        </p>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 10, right: 20, bottom: 5, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: "#52525b", fontSize: 11 }} />
            <YAxis tick={{ fill: "#52525b", fontSize: 10 }} tickFormatter={fmt} />
            <Tooltip
              contentStyle={{ background: "#131316", border: "1px solid #27272a", borderRadius: 6, color: "#e4e4e7", fontSize: 12 }}
              formatter={(v: any, name: any) => {
                if (name === "base") return [null, null]
                return [fmt(Number(v)), "Valor"]
              }}
            />
            <ReferenceLine y={meta} stroke="#52525b" strokeDasharray="4 4" strokeWidth={1} />
            {/* Invisible base bar */}
            <Bar dataKey="base" stackId="stack" fill="transparent" isAnimationActive={false} />
            {/* Visible value bar */}
            <Bar dataKey="value" stackId="stack" radius={[3, 3, 0, 0]}>
              {data.map((entry, i) => (
                <Cell key={i} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <div className="flex gap-4 mt-2 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-[#a1a1aa]" /> Meta</span>
          <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm" style={{ background: data[1].fill }} /> Realizado</span>
          <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-[#3f3f46]" /> Gap restante</span>
        </div>
      </CardContent>
    </Card>
  )
}
