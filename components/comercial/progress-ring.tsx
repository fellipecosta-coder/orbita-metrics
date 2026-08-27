"use client"

/**
 * Progress Ring — CSS-only, 36px, padrao Linear.
 * Verde >=80%, amarelo >=50%, vermelho <50%.
 * Indicador de status 8px (ponto colorido).
 */

interface Props {
  pct: number
  size?: number
  strokeWidth?: number
  showLabel?: boolean
}

export function ProgressRing({ pct, size = 36, strokeWidth = 3, showLabel = true }: Props) {
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (Math.min(pct, 100) / 100) * circumference

  const color = pct >= 80 ? "var(--signal-success)"
    : pct >= 50 ? "var(--signal-warning)"
    : "var(--signal-danger)"

  return (
    <div className="inline-flex items-center gap-1.5">
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={radius}
          fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={strokeWidth} />
        <circle cx={size / 2} cy={size / 2} r={radius}
          fill="none" stroke={color} strokeWidth={strokeWidth}
          strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.6s cubic-bezier(0.16, 1, 0.3, 1)" }} />
      </svg>
      {showLabel && (
        <span className="text-[11px] tabular-nums font-medium" style={{ color }}>
          {pct}%
        </span>
      )}
    </div>
  )
}

/**
 * Status Dot — 8px ponto colorido (Linear pattern).
 * Substitui badges de texto por indicador visual minimo.
 */
export function StatusDot({ status }: { status: "success" | "warning" | "danger" | "neutral" }) {
  const colors = {
    success: "bg-signal-success",
    warning: "bg-signal-warning",
    danger: "bg-signal-danger",
    neutral: "bg-muted-foreground",
  }
  return <div className={`w-2 h-2 rounded-full ${colors[status]}`} />
}
