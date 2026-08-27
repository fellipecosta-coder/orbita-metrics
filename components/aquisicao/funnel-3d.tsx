"use client"

/**
 * Funnel3D — funil de aquisição faux-3D (frustums empilhados em SVG).
 *
 * Porta o protótipo do redesign CFO, realinhado à linguagem Órbita:
 *   · zinc  = tráfego frio / topo indiferenciado
 *   · indigo = jornada de qualificação (accent da marca)
 *   · emerald = sinal real (venda fechada)
 *
 * Recebe as fases já montadas pelo chamador (dados reais de `funil_snippet`).
 * Fases sem fonte real (impressões, cliques, SQL do protótipo) são
 * simplesmente omitidas — sem números inventados.
 */

import { useState } from "react"
import { fmtNum } from "@/lib/format"

export interface FunnelPhase {
  name: string
  value: number
  sub: string
  /** hex base color, ex "#4338ca" */
  color: string
}

// hex shade: amt em [-1,1] (+ clareia, - escurece)
function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16)
  let r = (n >> 16) & 255
  let g = (n >> 8) & 255
  let b = n & 255
  const t = amt < 0 ? 0 : 255
  const p = Math.abs(amt)
  r = Math.round((t - r) * p + r)
  g = Math.round((t - g) * p + g)
  b = Math.round((t - b) * p + b)
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`
}

const pct1 = (v: number) =>
  `${v.toFixed(v < 1 ? 2 : 1).replace(".", ",")}%`

// geometria
const CX = 286
const TOP_Y = 40
const LAYER_H = 52
const GAP = 13
const RYF = 0.2 // fator de profundidade (perspectiva)
const TOP_HW = 210
const BOT_HW = 40

export function Funnel3D({
  phases,
  height,
}: {
  phases: FunnelPhase[]
  height?: number
}) {
  const [active, setActive] = useState<number | null>(null)
  const n = phases.length
  if (n === 0) return null

  // half-widths suaves (n+1 pontos), independente dos valores → sempre "funil"
  const HW = Array.from({ length: n + 1 }, (_, i) =>
    TOP_HW - (TOP_HW - BOT_HW) * (i / n),
  )
  const totalTop = phases[0].value || 1
  const svgH = height ?? TOP_Y + n * (LAYER_H + GAP) + 60

  function layerGeom(i: number) {
    const topHW = HW[i]
    const botHW = HW[i + 1]
    const topY = TOP_Y + i * (LAYER_H + GAP)
    const botY = topY + LAYER_H
    return {
      topHW,
      botHW,
      topY,
      botY,
      ry: topHW * RYF,
      ryB: botHW * RYF,
      midY: topY + LAYER_H / 2,
    }
  }

  return (
    <svg
      width="100%"
      viewBox={`0 0 900 ${svgH}`}
      style={{ display: "block", overflow: "visible" }}
      onMouseLeave={() => setActive(null)}
    >
      <defs>
        {phases.map((p, i) => (
          <g key={i}>
            <linearGradient id={`f3-side-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={shade(p.color, 0.12)} />
              <stop offset="100%" stopColor={shade(p.color, -0.34)} />
            </linearGradient>
            <radialGradient id={`f3-top-${i}`} cx="42%" cy="38%" r="75%">
              <stop offset="0%" stopColor={shade(p.color, 0.4)} />
              <stop offset="100%" stopColor={shade(p.color, 0.02)} />
            </radialGradient>
          </g>
        ))}
      </defs>

      {/* sombra de chão */}
      <ellipse
        cx={CX}
        cy={TOP_Y + n * (LAYER_H + GAP) + 8}
        rx={120}
        ry={18}
        fill="rgba(0,0,0,0.55)"
        style={{ filter: "blur(9px)" }}
      />

      {phases.map((p, i) => {
        const g = layerGeom(i)
        const dim = active != null && active !== i
        const lift = active === i
        const oy = lift ? -2 : 0
        const sharePct = (p.value / totalTop) * 100
        const conv = i > 0 ? (p.value / (phases[i - 1].value || 1)) * 100 : null
        const body = [
          `M${CX - g.topHW},${g.topY}`,
          `A${g.topHW},${g.ry} 0 0 1 ${CX + g.topHW},${g.topY}`,
          `L${CX + g.botHW},${g.botY}`,
          `A${g.botHW},${g.ryB} 0 0 0 ${CX - g.botHW},${g.botY}`,
          "Z",
        ].join(" ")
        const labelX = CX + g.topHW
        return (
          <g
            key={i}
            transform={`translate(0,${oy})`}
            style={{
              transition: "opacity .2s, transform .2s",
              opacity: dim ? 0.34 : 1,
              cursor: "pointer",
            }}
            onMouseEnter={() => setActive(i)}
          >
            {/* corpo / lateral */}
            <path
              d={body}
              fill={`url(#f3-side-${i})`}
              stroke={shade(p.color, -0.45)}
              strokeWidth="0.75"
            />
            {/* disco superior */}
            <ellipse
              cx={CX}
              cy={g.topY}
              rx={g.topHW}
              ry={g.ry}
              fill={`url(#f3-top-${i})`}
              stroke={shade(p.color, 0.28)}
              strokeWidth="0.75"
            />
            {/* valor sobre o disco */}
            <text
              x={CX}
              y={g.topY + 4}
              textAnchor="middle"
              fontSize="13"
              fontWeight="800"
              fill="rgba(255,255,255,0.9)"
              style={{ letterSpacing: "-0.02em" }}
            >
              {fmtNum(p.value)}
            </text>

            {/* leader line + rótulo à direita */}
            <line
              x1={labelX}
              y1={g.midY}
              x2={596}
              y2={g.midY}
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="1"
            />
            <circle cx={labelX} cy={g.midY} r="2.5" fill="rgba(255,255,255,0.3)" />
            <g transform={`translate(610,${g.midY})`}>
              <text
                x="0"
                y="-7"
                fontSize="10"
                fontWeight="700"
                fill="#a1a1aa"
                letterSpacing="0.14em"
              >
                {p.name.toUpperCase()}
              </text>
              <text
                x="0"
                y="-7"
                dx={p.name.length * 6.6 + 12}
                fontSize="9"
                fill="#52525b"
              >
                {p.sub}
              </text>
              <text
                x="0"
                y="14"
                fontSize="22"
                fontWeight="800"
                fill="#fafafa"
                style={{ letterSpacing: "-0.03em" }}
              >
                {fmtNum(p.value)}
              </text>
              <text x="150" y="13" fontSize="10" fill="#52525b" className="font-mono">
                {pct1(sharePct)}
              </text>
            </g>

            {/* badge de conversão de etapa à esquerda */}
            {conv != null && (
              <g transform={`translate(${CX - g.topHW - 14},${g.topY - GAP / 2})`}>
                <rect
                  x="-58"
                  y="-11"
                  width="58"
                  height="20"
                  rx="10"
                  fill="rgba(255,255,255,0.03)"
                  stroke="rgba(255,255,255,0.06)"
                />
                <text
                  x="-29"
                  y="3"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  className="font-mono"
                  fill={conv >= 40 ? "#22c55e" : conv >= 10 ? "#e4e4e7" : "#f59e0b"}
                >
                  ↓ {conv.toFixed(conv < 10 ? 1 : 0).replace(".", ",")}%
                </text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}
