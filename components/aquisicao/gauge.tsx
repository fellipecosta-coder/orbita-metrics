"use client"

/**
 * Gauge — arco semicircular de atingimento de meta (porta o Gauge do
 * protótipo CFO / cfo-charts). Cor como sinal: ≥100% verde · ≥70% âmbar · resto vermelho.
 */

export function Gauge({
  pct,
  label,
  sub,
  size = 176,
  color,
}: {
  pct: number
  label?: string
  sub?: string
  size?: number
  color?: string
}) {
  const r = size / 2 - 12
  const cx = size / 2
  const cy = size / 2
  const C = Math.PI * r
  const clamped = Math.max(0, Math.min(100, pct))
  const col = color || (pct >= 100 ? "#22c55e" : pct >= 70 ? "#f59e0b" : "#ef4444")
  return (
    <svg width={size} height={size / 2 + 22} viewBox={`0 0 ${size} ${size / 2 + 22}`} style={{ display: "block" }}>
      <path
        d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke={col}
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${(clamped / 100) * C} ${C}`}
        style={{ transition: "stroke-dasharray .7s cubic-bezier(0.16,1,0.3,1)" }}
      />
      <text x={cx} y={cy - 4} textAnchor="middle" fontSize="22" fontWeight="700" fill="#fafafa" style={{ letterSpacing: "-0.03em" }}>
        {label ?? `${Math.round(pct)}%`}
      </text>
      {sub && (
        <text x={cx} y={cy + 12} textAnchor="middle" fontSize="9.5" fill="#71717a" className="font-mono">
          {sub}
        </text>
      )}
    </svg>
  )
}
