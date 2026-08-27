interface Props {
  pct: number
  inverse?: boolean
  compareLabel?: string
  size?: "sm" | "md"
}

export function DeltaBadge({ pct, inverse, compareLabel, size = "sm" }: Props) {
  const positive = pct > 0
  const isGood = inverse ? !positive : positive
  const color = pct === 0
    ? "text-zinc-500"
    : isGood
    ? "text-emerald-400/90"
    : "text-rose-400/90"
  const arrow = pct === 0 ? "—" : positive ? "▲" : "▼"
  const formatted = pct === 0 ? "0%" : `${Math.abs(pct).toFixed(1)}%`
  const sizeClass = size === "md" ? "text-[12px]" : "text-[11px]"
  return (
    <span
      className={`inline-flex items-center gap-1 font-medium tabular-nums ${sizeClass} ${color}`}
      title={compareLabel}
    >
      <span aria-hidden>{arrow}</span>
      {formatted}
    </span>
  )
}
