"use client"

/**
 * Sparkline SVG inline — sem dep de Recharts pra render leve.
 * Usa polygon (area fill) + polyline (linha) + dot no último valor.
 */

interface Props {
  /** Pontos. Ordem cronológica (esquerda → direita). */
  data: Array<{ x: string | number; y: number }>
  width?: number
  height?: number
  stroke?: string         // CSS color
  fill?: string           // CSS color (com alpha)
  showDot?: boolean
  ariaLabel?: string
}

export function Sparkline({
  data,
  width = 120,
  height = 32,
  stroke = "#c8a96e",
  fill = "rgba(200, 169, 110, 0.15)",
  showDot = true,
  ariaLabel,
}: Props) {
  if (!data || data.length === 0) {
    return (
      <div
        className="inline-block text-[10px] text-muted-foreground/40"
        style={{ width, height, lineHeight: `${height}px` }}
      >
        —
      </div>
    )
  }

  const values = data.map((d) => d.y)
  const minY = Math.min(...values, 0)
  const maxY = Math.max(...values, 1)
  const range = maxY - minY || 1
  const stepX = data.length > 1 ? width / (data.length - 1) : width

  const points = data.map((d, i) => {
    const x = i * stepX
    const y = height - ((d.y - minY) / range) * height
    return [x, isNaN(y) ? height : y] as const
  })

  const polyline = points.map(([x, y]) => `${x},${y}`).join(" ")
  const polygon = `0,${height} ${polyline} ${width},${height}`
  const [lastX, lastY] = points[points.length - 1]

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      className="overflow-visible"
    >
      <polygon points={polygon} fill={fill} />
      <polyline
        points={polyline}
        fill="none"
        stroke={stroke}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {showDot && (
        <>
          <circle cx={lastX} cy={lastY} r={3} fill={stroke} />
          <circle cx={lastX} cy={lastY} r={5} fill={stroke} opacity={0.25} />
        </>
      )}
    </svg>
  )
}
