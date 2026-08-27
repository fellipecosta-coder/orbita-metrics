// Sparkline rica pro chat — extensão do componente base com header + delta.
// Renderizado quando o assistant emite ```sparkline {json} ``` fence.

import { Sparkline } from "@/components/aquisicao/sparkline"
import { TrendingUp, TrendingDown, Minus } from "lucide-react"
import { cn } from "@/lib/utils"

export interface ChatSparklineSpec {
  title?: string
  values: number[]
  /** Labels alinhados aos values (mesmo length). Opcional. */
  labels?: string[]
  /** Cor da linha. Default emerald. */
  color?: "emerald" | "cyan" | "violet" | "amber" | "rose"
  /** Sufixo do valor (R$, %, etc). Default vazio. */
  unit?: string
  /** Mostra o "valor atual" grande à direita. Default true. */
  showCurrent?: boolean
}

const COLOR_MAP: Record<NonNullable<ChatSparklineSpec["color"]>, { stroke: string; fill: string }> = {
  emerald: { stroke: "rgb(52, 211, 153)", fill: "rgba(52, 211, 153, 0.15)" },
  cyan:    { stroke: "rgb(34, 211, 238)", fill: "rgba(34, 211, 238, 0.15)" },
  violet:  { stroke: "rgb(167, 139, 250)", fill: "rgba(167, 139, 250, 0.15)" },
  amber:   { stroke: "rgb(251, 191, 36)", fill: "rgba(251, 191, 36, 0.15)" },
  rose:    { stroke: "rgb(244, 114, 182)", fill: "rgba(244, 114, 182, 0.15)" },
}

function fmtCompact(v: number): string {
  if (!Number.isFinite(v)) return "—"
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`
  if (Math.abs(v) >= 100) return v.toFixed(0)
  return v.toFixed(1).replace(".0", "")
}

export function ChatSparkline({ spec }: { spec: ChatSparklineSpec }) {
  const { title, values, labels, color = "emerald", unit = "", showCurrent = true } = spec

  if (!values || values.length === 0) {
    return (
      <div className="my-3 inline-flex items-center gap-2 rounded-md border border-dashed border-border/40 bg-card/40 px-3 py-2 text-[11px] text-muted-foreground">
        — sem dados —
      </div>
    )
  }

  const data = values.map((y, i) => ({ x: labels?.[i] ?? i, y }))
  const first = values[0]
  const last = values[values.length - 1]
  const delta = first === 0 ? null : ((last - first) / Math.abs(first)) * 100

  const colors = COLOR_MAP[color]
  const TrendIcon = delta === null ? Minus : delta > 0.5 ? TrendingUp : delta < -0.5 ? TrendingDown : Minus
  const trendColor =
    delta === null ? "text-muted-foreground"
    : delta > 0.5 ? "text-emerald-300"
    : delta < -0.5 ? "text-rose-300"
    : "text-muted-foreground"

  return (
    <div className="my-3 inline-flex w-full max-w-md items-center gap-4 rounded-xl border border-border/40 bg-card/40 px-4 py-3">
      <div className="flex-1 min-w-0">
        {title && (
          <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">
            {title}
          </p>
        )}
        <Sparkline
          data={data}
          width={180}
          height={36}
          stroke={colors.stroke}
          fill={colors.fill}
          ariaLabel={title ?? "Sparkline"}
        />
      </div>
      {showCurrent && (
        <div className="shrink-0 text-right">
          <div className="text-[18px] font-bold tabular-nums text-foreground">
            {unit && unit !== "%" ? `${unit} ` : ""}{fmtCompact(last)}{unit === "%" ? "%" : ""}
          </div>
          {delta !== null && (
            <div className={cn("inline-flex items-center gap-1 text-[11px] font-medium tabular-nums", trendColor)}>
              <TrendIcon className="h-3 w-3" />
              {delta > 0 ? "+" : ""}{delta.toFixed(1).replace(".", ",")}%
            </div>
          )}
        </div>
      )}
    </div>
  )
}
