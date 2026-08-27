interface CloserCardProps {
  name: string
  faturamento: number
  vendas: number
  pct_meta: number
  meta_fat: number
  diff_ritmo: number
  show_rate?: number
  conversao?: number
}

function statusBadge(diff: number) {
  if (diff >= 5)   return { color: "#22c55e", label: "ACIMA" }
  if (diff >= -5)  return { color: "#71717a", label: "NO RITMO" }
  if (diff >= -15) return { color: "#f59e0b", label: "ATENÇÃO" }
  return             { color: "#ef4444", label: "CRÍTICO" }
}

function signalColor(val: number, good: number, ok: number) {
  return val >= good ? "#22c55e" : val >= ok ? "#f59e0b" : "#ef4444"
}

function fmtBRL(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`
  if (v >= 1_000)     return `R$ ${Math.round(v / 1_000)}k`
  return `R$ ${v.toFixed(0)}`
}

export function CloserCard({
  name, faturamento, vendas, pct_meta, meta_fat, diff_ritmo, show_rate, conversao,
}: CloserCardProps) {
  const st = statusBadge(diff_ritmo)

  return (
    <div className="rounded-xl border border-white/[0.06] bg-gradient-to-br from-white/[0.03] to-white/[0.01] p-4">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[12px] font-semibold text-zinc-200 truncate">{name}</p>
        <span
          className="text-[8.5px] font-bold uppercase tracking-[0.14em] px-2 py-0.5 rounded-full border ml-2 shrink-0"
          style={{ color: st.color, background: `${st.color}12`, borderColor: `${st.color}28` }}
        >
          {st.label}
        </span>
      </div>

      {/* Hero */}
      <p className="text-[20px] font-bold tabular-nums tracking-tight text-zinc-100">
        {fmtBRL(faturamento)}
      </p>
      <p className="text-[9.5px] text-zinc-600 mt-0.5">
        meta {fmtBRL(meta_fat)} · {vendas} vendas
      </p>

      {/* Progress bar */}
      <div className="mt-3">
        <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700"
            style={{
              width: `${Math.min(pct_meta, 100)}%`,
              background: st.color,
            }}
          />
        </div>
        <div className="mt-1 flex justify-between">
          <span className="text-[9px] tabular-nums text-zinc-500">{pct_meta}%</span>
          <span className="text-[9px] tabular-nums font-medium" style={{ color: st.color }}>
            {diff_ritmo >= 0 ? "+" : ""}{diff_ritmo} p.p.
          </span>
        </div>
      </div>

      {/* Sub stats */}
      {(show_rate !== undefined || conversao !== undefined) && (
        <div className="mt-2.5 flex gap-3">
          {show_rate !== undefined && (
            <span className="text-[9px] tabular-nums" style={{ color: signalColor(show_rate, 80, 70) }}>
              Show {show_rate}%
            </span>
          )}
          {conversao !== undefined && (
            <span className="text-[9px] tabular-nums" style={{ color: signalColor(conversao, 28, 22) }}>
              Conv. {conversao}%
            </span>
          )}
        </div>
      )}
    </div>
  )
}
