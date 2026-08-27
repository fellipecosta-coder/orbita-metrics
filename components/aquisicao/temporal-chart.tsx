"use client"

/**
 * TemporalChart — série temporal multi-grão (spec §12).
 *
 * Mostra faturamento (Montante) por bucket, com 3 séries:
 *   - atual (linha sólida cor ouro)
 *   - anterior — mesmo tamanho de janela anterior (tracejada cinza)
 *   - yoy — mesma janela 1 ano atrás (pontilhada azul claro)
 *
 * Tem seletor de grão (dia/semana/mês/trim/sem/ano) + atalhos de janela.
 */

import { useMemo, useState } from "react"
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { useTemporalSeries, type Grao } from "@/hooks/use-temporal-series"
import { CATEGORIA, CATEGORIA_LABEL } from "@/lib/types/categoria"
import { cn } from "@/lib/utils"
import { DrillDrawer } from "./drill-drawer"

const GRAOS: { value: Grao; label: string; short: string }[] = [
  { value: "dia", label: "Diário", short: "D" },
  { value: "semana", label: "Semanal", short: "S" },
  { value: "mes", label: "Mensal", short: "M" },
  { value: "trimestre", label: "Trimestral", short: "T" },
  { value: "semestre", label: "Semestral", short: "Sm" },
  { value: "ano", label: "Anual", short: "A" },
]

const ATALHOS: { value: string; label: string }[] = [
  { value: "mtd", label: "MTD" },
  { value: "qtd", label: "QTD" },
  { value: "ytd", label: "YTD" },
  { value: "ultimos_30", label: "30d" },
  { value: "ultimos_90", label: "90d" },
]

const CAT_COLOR: Record<string, string> = {
  Aquisicao: "#10b981",
  Ascensao: "#f59e0b",
  Renovacao: "#0ea5e9",
}

function fmtBRLcompact(v: number): string {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${v.toFixed(0)}`
}

interface Props {
  /** Atalho inicial. */
  defaultAtalho?: string
  /** Grão inicial. */
  defaultGrao?: Grao
  className?: string
}

export function TemporalChart({
  defaultAtalho = "ytd",
  defaultGrao = "mes",
  className,
}: Props) {
  const [grao, setGrao] = useState<Grao>(defaultGrao)
  const [atalho, setAtalho] = useState<string>(defaultAtalho)
  const [drillBucket, setDrillBucket] = useState<string | null>(null)

  const { data, loading, error } = useTemporalSeries({
    grao,
    atalho,
    dims: "categoria",
  })

  // Pivot dos buckets atual → cada bucket vira uma linha com 3 colunas
  // (Aquisicao/Ascensao/Renovacao) pra empilhar no AreaChart.
  const chartData = useMemo(() => {
    if (!data) return []
    const buckets = new Map<string, Record<string, number | string>>()
    for (const row of data.atual) {
      const b = row.bucket
      if (!buckets.has(b)) {
        buckets.set(b, { bucket: b, Aquisicao: 0, Ascensao: 0, Renovacao: 0 })
      }
      const cat = row.categoria
      if (cat === "Aquisicao" || cat === "Ascensao" || cat === "Renovacao") {
        const entry = buckets.get(b)!
        entry[cat] = (entry[cat] as number) + row.montante
      }
    }
    return Array.from(buckets.values()).sort((a, b) =>
      String(a.bucket).localeCompare(String(b.bucket))
    )
  }, [data])

  const deltaAnt: number | null = data?.deltas.vs_anterior_pct ?? null
  const deltaYoy: number | null = data?.deltas.vs_yoy_pct ?? null

  return (
    <section className={cn("rounded-2xl border border-border/60 bg-card/40 p-5", className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Série temporal · Faturamento por categoria
          </h2>
          <p className="mt-0.5 text-[10.5px] text-muted-foreground/70">
            {data?.janelas.atual.inicio} → {data?.janelas.atual.fim} ·{" "}
            grão {GRAOS.find((g) => g.value === grao)?.label.toLowerCase()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Atalhos */}
          <div className="flex items-center gap-1 rounded-full border border-border/60 bg-card p-0.5">
            {ATALHOS.map((a) => (
              <button
                key={a.value}
                onClick={() => setAtalho(a.value)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider transition",
                  atalho === a.value
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
          {/* Grão */}
          <div className="flex items-center gap-1 rounded-full border border-border/60 bg-card p-0.5">
            {GRAOS.map((g) => (
              <button
                key={g.value}
                onClick={() => setGrao(g.value)}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-wider transition",
                  grao === g.value
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                )}
                title={g.label}
              >
                {g.short}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/[0.06] px-3 py-2 text-[11.5px] text-rose-300">
          {error}
        </div>
      )}

      {/* Resumo numérico — deltas vs anterior e YoY */}
      {data && (
        <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[11px]">
          <span>
            <span className="text-muted-foreground">Total atual: </span>
            <span className="font-mono font-semibold tabular-nums">
              {fmtBRLcompact(data.totais.atual.montante)}
            </span>
          </span>
          {deltaAnt !== null && (
            <span>
              <span className="text-muted-foreground">vs anterior: </span>
              <span
                className={cn(
                  "font-mono font-semibold tabular-nums",
                  deltaAnt >= 0 ? "text-emerald-400" : "text-rose-400"
                )}
              >
                {deltaAnt >= 0 ? "+" : ""}
                {(deltaAnt * 100).toFixed(1)}%
              </span>
            </span>
          )}
          {deltaYoy !== null && (
            <span>
              <span className="text-muted-foreground">YoY: </span>
              <span
                className={cn(
                  "font-mono font-semibold tabular-nums",
                  deltaYoy >= 0 ? "text-emerald-400" : "text-rose-400"
                )}
              >
                {deltaYoy >= 0 ? "+" : ""}
                {(deltaYoy * 100).toFixed(1)}%
              </span>
            </span>
          )}
        </div>
      )}

      {/* Chart */}
      <div className="h-64 w-full">
        {loading || !data ? (
          <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground/60">
            {loading ? "Carregando…" : "Sem dados."}
          </div>
        ) : chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground/60">
            Sem dados no período/grão selecionados.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
              onClick={(e) => {
                const label = (e as { activeLabel?: string })?.activeLabel
                if (typeof label === "string") setDrillBucket(label)
              }}
              style={{ cursor: "pointer" }}
            >
              <defs>
                {Object.entries(CAT_COLOR).map(([k, color]) => (
                  <linearGradient key={k} id={`grad-${k}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={color} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={color} stopOpacity={0.05} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
              <XAxis
                dataKey="bucket"
                tick={{ fontSize: 10, fill: "#71717a" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 10, fill: "#71717a" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => fmtBRLcompact(Number(v))}
                width={55}
              />
              <Tooltip
                contentStyle={{
                  background: "#0a0a0c",
                  border: "1px solid rgba(255,255,255,0.06)",
                  borderRadius: 8,
                  color: "#e4e4e7",
                  fontSize: 11,
                }}
                formatter={(value, name) => [
                  fmtBRLcompact(Number(value) || 0),
                  CATEGORIA_LABEL[String(name) as keyof typeof CATEGORIA_LABEL] ?? String(name),
                ]}
              />
              <Legend
                wrapperStyle={{ fontSize: 11 }}
                formatter={(value: string) =>
                  CATEGORIA_LABEL[value as keyof typeof CATEGORIA_LABEL] ?? value
                }
              />
              {["Aquisicao", "Ascensao", "Renovacao"].map((cat) => (
                <Area
                  key={cat}
                  type="monotone"
                  dataKey={cat}
                  stackId="1"
                  stroke={CAT_COLOR[cat]}
                  fill={`url(#grad-${cat})`}
                  strokeWidth={1.5}
                  isAnimationActive
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2.5 text-[10px] text-muted-foreground/60">
        <span>
          Anterior {data?.janelas.anterior.inicio}→{data?.janelas.anterior.fim} · YoY{" "}
          {data?.janelas.yoy.inicio}→{data?.janelas.yoy.fim}
        </span>
        <span className="text-muted-foreground/50">
          Clique num bucket pra ver as operações
        </span>
      </div>

      {/* Drill-down ao grão atômico (spec §12.1) */}
      <DrillDrawer
        open={drillBucket !== null}
        onClose={() => setDrillBucket(null)}
        grao={grao}
        bucket={drillBucket}
      />
    </section>
  )
}
