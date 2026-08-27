// Gráfico horizontal de ranking — barras proporcionais ao maior valor.
// Usado pra "Top closers", "Top categorias", "Top formas de pagamento".

import { cn } from "@/lib/utils"

export interface BarRankingItem {
  label: string
  valor: number
  qtd: number
  sub?: string
}

interface BarRankingProps {
  title: string
  items: BarRankingItem[]
  icon?: React.ReactNode
  /** Cor da primeira barra (rank 1). Demais ficam neutras. */
  highlightColor?: string
  limit?: number
  emptyMessage?: string
  onItemClick?: (item: BarRankingItem) => void
  /** Formata o valor numérico. Default: número puro. */
  fmtValor?: (v: number) => string
}

export function BarRanking({
  title,
  items,
  icon,
  highlightColor = "bg-cyan-400/80",
  limit = 10,
  emptyMessage = "Sem dados no período.",
  onItemClick,
  fmtValor = (v) => v.toLocaleString("pt-BR"),
}: BarRankingProps) {
  const data = items.slice(0, limit)
  const max = Math.max(...data.map((d) => d.valor), 0)
  const interactive = !!onItemClick

  return (
    <section className="rounded-xl border border-white/[0.06] bg-white/[0.01] p-5">
      <h3 className="mb-4 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
        {icon} {title}
      </h3>

      {data.length === 0 ? (
        <p className="text-[12px] text-zinc-600">{emptyMessage}</p>
      ) : (
        <ol className="space-y-2">
          {data.map((item, i) => {
            const w = max > 0 ? (item.valor / max) * 100 : 0
            const isTop = i === 0
            return (
              <li
                key={item.label}
                className={cn(
                  "group/row flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors",
                  interactive && "cursor-pointer hover:bg-white/[0.03] focus-visible:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
                )}
                tabIndex={interactive ? 0 : -1}
                role={interactive ? "button" : undefined}
                onClick={interactive ? () => onItemClick?.(item) : undefined}
                onKeyDown={
                  interactive
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault()
                          onItemClick?.(item)
                        }
                      }
                    : undefined
                }
              >
                <span className="w-5 shrink-0 text-center font-mono text-[10px] text-zinc-600 tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[12px] font-medium text-zinc-200" title={item.label}>
                      {item.label}
                    </span>
                    <span className="shrink-0 text-[12px] font-semibold tabular-nums text-zinc-100">
                      {fmtValor(item.valor)}
                    </span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-white/[0.04]">
                    <div
                      className={cn("h-full transition-all", isTop ? highlightColor : "bg-zinc-500/35")}
                      style={{ width: `${w}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-zinc-600 tabular-nums">
                    <span>{item.qtd} {item.qtd === 1 ? "operação" : "operações"}</span>
                    {item.sub && <span>{item.sub}</span>}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
