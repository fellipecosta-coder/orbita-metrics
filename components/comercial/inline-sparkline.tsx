"use client"

/**
 * Inline Sparkline — SVG puro, 80x24px, zero deps.
 * Cabe dentro de uma celula de tabela.
 * Padrao Linear/Stripe: linha fina + area sutil.
 */

interface Props {
  data: number[]
  width?: number
  height?: number
  color?: string
}

export function InlineSparkline({ data, width = 80, height = 24, color = "#a1a1aa" }: Props) {
  if (!data.length || data.every(v => v === 0)) return null

  const max = Math.max(...data, 1)
  const min = Math.min(...data, 0)
  const range = max - min || 1

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width
    const y = height - ((v - min) / range) * (height - 4) - 2
    return `${x},${y}`
  }).join(" ")

  // Area path (fechado embaixo)
  const areaPath = `M0,${height} L${data.map((v, i) => {
    const x = (i / (data.length - 1)) * width
    const y = height - ((v - min) / range) * (height - 4) - 2
    return `${x},${y}`
  }).join(" L")} L${width},${height} Z`

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="inline-block align-middle">
      <path d={areaPath} fill={color} fillOpacity={0.08} />
      <polyline points={points} fill="none" stroke={color} strokeWidth={1.5}
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
