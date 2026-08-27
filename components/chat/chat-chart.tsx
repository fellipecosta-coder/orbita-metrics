"use client"

// Gráfico inline pra respostas do chat. Recebe um JSON spec simples e
// renderiza com recharts. Suporta 4 tipos comuns em conversas com diretoria.

import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LabelList,
  ResponsiveContainer,
} from "recharts"

export type ChartType = "bar" | "line" | "area" | "pie" | "horizontal_bar"
export type ValueFormat = "currency" | "number" | "percent" | "currency_compact"

export interface ChartSpec {
  type: ChartType
  title?: string
  subtitle?: string
  data: Array<{ name: string; value: number; [k: string]: string | number }>
  /** Chave usada como label (default: "name") */
  name_key?: string
  /** Chave do valor primário (default: "value"). Pode ser array pra séries múltiplas */
  value_keys?: string[]
  format?: ValueFormat
  /** Cor base — verde/azul/cyan/violet/amber/rose. Default: cyan */
  accent?: "cyan" | "blue" | "emerald" | "violet" | "amber" | "rose"
}

const ACCENT: Record<NonNullable<ChartSpec["accent"]>, { rgb: string; bg: string; line: string }> = {
  cyan:    { rgb: "34, 211, 238",   bg: "rgba(34, 211, 238, 0.18)",   line: "rgb(103, 232, 249)" },
  blue:    { rgb: "59, 130, 246",   bg: "rgba(59, 130, 246, 0.18)",   line: "rgb(147, 197, 253)" },
  emerald: { rgb: "16, 185, 129",   bg: "rgba(16, 185, 129, 0.18)",   line: "rgb(110, 231, 183)" },
  violet:  { rgb: "168, 85, 247",   bg: "rgba(168, 85, 247, 0.18)",   line: "rgb(216, 180, 254)" },
  amber:   { rgb: "245, 158, 11",   bg: "rgba(245, 158, 11, 0.18)",   line: "rgb(252, 211, 77)" },
  rose:    { rgb: "244, 63, 94",    bg: "rgba(244, 63, 94, 0.18)",    line: "rgb(253, 164, 175)" },
}

const LEGEND_STYLE = { fontSize: 11, color: "#a1a1aa", paddingTop: 6 }
const LABEL_STYLE = { fontSize: 10, fill: "#d4d4d8", fontWeight: 600 }

const PIE_COLORS = [
  "rgb(34, 211, 238)",   // cyan
  "rgb(59, 130, 246)",   // blue
  "rgb(168, 85, 247)",   // violet
  "rgb(16, 185, 129)",   // emerald
  "rgb(245, 158, 11)",   // amber
  "rgb(244, 63, 94)",    // rose
]

function fmt(v: number, fmtType?: ValueFormat) {
  if (fmtType === "percent") return `${v.toFixed(1)}%`
  if (fmtType === "currency_compact") {
    if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`
    if (Math.abs(v) >= 1_000) return `R$ ${Math.round(v / 1_000)}k`
    return `R$ ${v.toFixed(0)}`
  }
  if (fmtType === "currency") {
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
  }
  return v.toLocaleString("pt-BR")
}

interface TooltipProps {
  active?: boolean
  payload?: Array<{ value: number; name: string }>
  label?: string
}

function customTooltip(spec: ChartSpec) {
  // eslint-disable-next-line react/display-name
  return ({ active, payload, label }: TooltipProps) => {
    if (!active || !payload || payload.length === 0) return null
    return (
      <div className="rounded-md border border-white/[0.1] bg-zinc-900/95 px-2.5 py-1.5 text-[11px] shadow-xl backdrop-blur">
        {label && <div className="mb-0.5 font-medium text-zinc-300">{label}</div>}
        {payload.map((p, i) => (
          <div key={i} className="tabular-nums text-zinc-200">
            {p.name && payload.length > 1 ? `${p.name}: ` : ""}
            {fmt(p.value, spec.format)}
          </div>
        ))}
      </div>
    )
  }
}

// Tolerância a desvios do modelo (output é não-determinístico): aceita
// "donut"→pie e auto-detecta a chave de valor quando vem "valor"/"quantidade"
// em vez de "value". Sem isso, dataKey não casa e o gráfico renderiza vazio.
function normalizeSpec(raw: ChartSpec): ChartSpec {
  const spec: ChartSpec = { ...raw }
  if ((spec.type as string) === "donut") spec.type = "pie"
  const data = spec.data ?? []
  const nameKey = spec.name_key ?? "name"
  if (!spec.value_keys || spec.value_keys.length === 0) {
    const first = (data[0] ?? {}) as Record<string, unknown>
    if (typeof first.value === "number") {
      spec.value_keys = ["value"]
    } else {
      const numeric = Object.keys(first).filter(
        (k) => k !== nameKey && k !== "name" && typeof first[k] === "number",
      )
      spec.value_keys = numeric.length > 0 ? numeric : ["value"]
    }
  }
  return spec
}

export function ChatChart({ spec: rawSpec }: { spec: ChartSpec }) {
  const spec = normalizeSpec(rawSpec)
  const accent = ACCENT[spec.accent ?? "cyan"]
  const nameKey = spec.name_key ?? "name"
  const valueKeys = spec.value_keys ?? ["value"]
  const multi = valueKeys.length > 1
  const TooltipContent = customTooltip(spec)

  const data = spec.data ?? []
  if (data.length === 0) {
    return (
      <div className="my-3 rounded-lg border border-dashed border-white/[0.06] px-4 py-3 text-[11.5px] text-zinc-500">
        (sem dados para o gráfico)
      </div>
    )
  }

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.015] p-4">
      {(spec.title || spec.subtitle) && (
        <div className="mb-3">
          {spec.title && (
            <div className="text-[12px] font-semibold tracking-tight text-zinc-100">
              {spec.title}
            </div>
          )}
          {spec.subtitle && (
            <div className="text-[11px] text-zinc-500">{spec.subtitle}</div>
          )}
        </div>
      )}
      <div style={{ width: "100%", height: 248 }}>
        <ResponsiveContainer width="100%" height="100%">
          {spec.type === "line" ? (
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis dataKey={nameKey} tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} tickFormatter={(v) => fmt(Number(v), spec.format)} width={55} />
              <Tooltip content={<TooltipContent />} cursor={{ stroke: "rgba(255,255,255,0.08)" }} />
              {multi && <Legend wrapperStyle={LEGEND_STYLE} iconType="plainline" iconSize={10} />}
              {valueKeys.map((k, i) => (
                <Line key={k} type="monotone" dataKey={k} stroke={i === 0 ? accent.line : PIE_COLORS[(i + 1) % PIE_COLORS.length]} strokeWidth={2} dot={false} isAnimationActive />
              ))}
            </LineChart>
          ) : spec.type === "area" ? (
            <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis dataKey={nameKey} tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} tickFormatter={(v) => fmt(Number(v), spec.format)} width={55} />
              <Tooltip content={<TooltipContent />} cursor={{ stroke: "rgba(255,255,255,0.08)" }} />
              {multi && <Legend wrapperStyle={LEGEND_STYLE} iconSize={10} />}
              {valueKeys.map((k, i) => (
                <Area key={k} type="monotone" dataKey={k} stroke={i === 0 ? accent.line : PIE_COLORS[(i + 1) % PIE_COLORS.length]} strokeWidth={2} fill={i === 0 ? accent.bg : "transparent"} fillOpacity={1} isAnimationActive />
              ))}
            </AreaChart>
          ) : spec.type === "pie" ? (
            <PieChart margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
              <Tooltip content={<TooltipContent />} />
              <Legend wrapperStyle={LEGEND_STYLE} iconType="circle" iconSize={9} />
              <Pie data={data} dataKey={valueKeys[0]} nameKey={nameKey} cx="50%" cy="48%" outerRadius={78} innerRadius={44} paddingAngle={2}
                   label={(e: { percent?: number }) => `${(((e.percent) ?? 0) * 100).toFixed(0)}%`} labelLine={false} stroke="none">
                {data.map((_, i) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} stroke="rgba(0,0,0,0.4)" strokeWidth={2} />
                ))}
              </Pie>
            </PieChart>
          ) : spec.type === "horizontal_bar" ? (
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 52, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.04)" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} tickFormatter={(v) => fmt(Number(v), spec.format)} />
              <YAxis type="category" dataKey={nameKey} tick={{ fontSize: 10, fill: "#a1a1aa" }} axisLine={false} tickLine={false} width={110} />
              <Tooltip content={<TooltipContent />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
              {multi && <Legend wrapperStyle={LEGEND_STYLE} iconSize={10} />}
              {valueKeys.map((k) => (
                <Bar key={k} dataKey={k} fill={accent.bg} stroke={accent.line} strokeWidth={1} radius={[0, 4, 4, 0]} isAnimationActive>
                  {!multi && <LabelList dataKey={k} position="right" formatter={(v) => fmt(Number(v), spec.format)} style={LABEL_STYLE} />}
                </Bar>
              ))}
            </BarChart>
          ) : (
            <BarChart data={data} margin={{ top: 20, right: 8, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis dataKey={nameKey} tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#71717a" }} axisLine={false} tickLine={false} tickFormatter={(v) => fmt(Number(v), spec.format)} width={55} />
              <Tooltip content={<TooltipContent />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
              {multi && <Legend wrapperStyle={LEGEND_STYLE} iconSize={10} />}
              {valueKeys.map((k) => (
                <Bar key={k} dataKey={k} fill={accent.bg} stroke={accent.line} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive>
                  {!multi && <LabelList dataKey={k} position="top" formatter={(v) => fmt(Number(v), spec.format)} style={LABEL_STYLE} />}
                </Bar>
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  )
}
