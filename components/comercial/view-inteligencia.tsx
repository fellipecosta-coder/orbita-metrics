"use client"

/**
 * Inteligencia de Dados — Monte Carlo-powered intelligence layer
 * ───────────────────────────────────────────────────────────────
 * 1. Health Score (macro view)
 * 2. Monte Carlo probability bands per KPI
 * 3. Risk Matrix (all metas at a glance)
 * 4. Workflow Bottleneck (funnel weakness detection)
 * 5. Weekly Momentum (acceleration/deceleration)
 * 6. Anomalies + Correlations
 */

import { Card, CardContent } from "@/components/ui/card"
import {
  ResponsiveContainer, BarChart, Bar, AreaChart, Area, ComposedChart,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, Cell, Line,
} from "recharts"
import type { DashboardData, IntelligenceData, MCMetric } from "@/lib/types"
import { useIntelligence } from "@/hooks/use-intelligence"
import { fmt, fmtK, fmtNum } from "@/lib/format"

function SL({ children }: { children: React.ReactNode }) {
  return <p className="text-label font-semibold text-muted-foreground mb-3">{children}</p>
}

const RISK_COLORS: Record<string, string> = {
  baixo: "#22c55e",
  moderado: "#f59e0b",
  alto: "#f97316",
  critico: "#ef4444",
  atingido: "#22c55e",
  nao_atingido: "#ef4444",
}

const RISK_LABELS: Record<string, string> = {
  baixo: "Baixo",
  moderado: "Moderado",
  alto: "Alto",
  critico: "Critico",
  atingido: "Meta Atingida",
  nao_atingido: "Nao Atingida",
}

const METRIC_LABELS: Record<string, string> = {
  faturamento: "Faturamento",
  vendas: "Vendas",
  agendamentos: "Agendamentos",
  leads: "Leads",
  mqls: "MQLs",
}

const MOMENTUM_LABELS: Record<string, { label: string; color: string }> = {
  acelerando: { label: "Acelerando", color: "#22c55e" },
  desacelerando: { label: "Desacelerando", color: "#ef4444" },
  estavel: { label: "Estavel", color: "#a1a1aa" },
  dados_insuficientes: { label: "Dados Insuficientes", color: "#71717a" },
  sem_dados: { label: "Sem Dados", color: "#71717a" },
}

function HealthGauge({ score }: { score: number }) {
  const color = score >= 70 ? "#22c55e" : score >= 40 ? "#f59e0b" : "#ef4444"
  const label = score >= 70 ? "Saudavel" : score >= 40 ? "Atencao" : "Critico"
  return (
    <div className="flex flex-col items-center">
      <div className="relative w-32 h-32">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="8" />
          <circle cx="50" cy="50" r="42" fill="none" stroke={color} strokeWidth="8"
            strokeDasharray={`${score * 2.64} ${264 - score * 2.64}`}
            strokeLinecap="round" className="transition-all duration-1000" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold font-heading tabular-nums" style={{ color }}>{score}</span>
          <span className="text-caption text-muted-foreground">/ 100</span>
        </div>
      </div>
      <p className="text-body font-semibold mt-2" style={{ color }}>{label}</p>
      <p className="text-caption text-muted-foreground">Saude Geral do Mes</p>
    </div>
  )
}

function ProbabilityBar({ metric, mc }: { metric: string; mc: MCMetric }) {
  const prob = mc.prob_hit_meta
  const color = RISK_COLORS[mc.risk_level]
  const isCurrency = metric === "faturamento"

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between items-baseline">
        <span className="text-body font-medium">{METRIC_LABELS[metric]}</span>
        <span className="text-body font-bold tabular-nums" style={{ color }}>{prob}%</span>
      </div>

      {/* Probability bar */}
      <div className="h-3 bg-secondary rounded-full overflow-hidden relative">
        <div className="h-full rounded-full transition-all duration-700"
          style={{ width: `${Math.min(prob, 100)}%`, background: `${color}cc` }} />
        {/* Meta line at 100% */}
        <div className="absolute top-0 h-full w-px bg-foreground/30" style={{ left: "100%" }} />
      </div>

      {/* Percentile band */}
      <div className="flex justify-between text-caption text-muted-foreground tabular-nums">
        <span>P10: {isCurrency ? fmtK(mc.percentiles.p10) : fmtNum(Math.round(mc.percentiles.p10))}</span>
        <span className="font-medium text-foreground/70">P50: {isCurrency ? fmtK(mc.percentiles.p50) : fmtNum(Math.round(mc.percentiles.p50))}</span>
        <span>P90: {isCurrency ? fmtK(mc.percentiles.p90) : fmtNum(Math.round(mc.percentiles.p90))}</span>
      </div>

      {/* Current + meta */}
      <div className="flex justify-between text-caption text-muted-foreground tabular-nums">
        <span>Atual: {isCurrency ? fmt(mc.current) : fmtNum(Math.round(mc.current))}</span>
        <span>Meta: {isCurrency ? fmt(mc.meta) : fmtNum(mc.meta)}</span>
        <span style={{ color }}>Risco: {RISK_LABELS[mc.risk_level]}</span>
      </div>

      {mc.remaining_daily_needed > 0 && (
        <p className="text-caption text-muted-foreground">
          Necessario/dia: {isCurrency ? fmt(mc.remaining_daily_needed) : Math.round(mc.remaining_daily_needed)}
        </p>
      )}
    </div>
  )
}

export function ViewInteligencia({ data, year, month }: { data: DashboardData; year: number; month: number }) {
  const { data: intel, loading, error } = useIntelligence(year, month)

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map(i => (
          <div key={i} className="skeleton h-40 rounded-xl" />
        ))}
      </div>
    )
  }

  if (error || !intel) {
    return (
      <Card>
        <CardContent className="p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-amber-400">Inteligência Comercial — Em construção</p>
          <p className="text-caption text-muted-foreground">
            A engine Monte Carlo ainda não está disponível neste ambiente.
            Os dados de vendas, agendamentos e leads continuam acessíveis nas abas anteriores.
          </p>
        </CardContent>
      </Card>
    )
  }

  const mc = intel.monte_carlo
  const { workflow, momentum, anomalies, correlations } = intel
  const metricOrder = ["faturamento", "vendas", "agendamentos", "leads", "mqls"] as const

  // Prepare risk matrix data for chart
  const riskData = metricOrder.map(m => ({
    name: METRIC_LABELS[m],
    prob: mc[m]?.prob_hit_meta || 0,
    risk: mc[m]?.risk_level || "critico",
    pctMeta: mc[m]?.pct_meta || 0,
  }))

  // Prepare weekly chart data
  const weekData = momentum.weeks.map(w => ({
    ...w,
    fatK: Math.round(w.faturamento / 1000),
  }))

  const momentumInfo = MOMENTUM_LABELS[momentum.trend]

  return (
    <div className="space-y-4 view-enter">

      {/* ── BLOCO 1: Health Score + Context ── */}
      <div className="grid md:grid-cols-3 gap-3">
        <Card className="md:col-span-1">
          <CardContent className="p-6 flex flex-col items-center justify-center">
            <SL>Saude do Mes</SL>
            <HealthGauge score={intel.health_score} />
            <div className="mt-4 text-center">
              <p className="text-caption text-muted-foreground">
                {intel.business_days.elapsed} de {intel.business_days.total} dias uteis
              </p>
              <p className="text-caption text-muted-foreground">
                {intel.business_days.remaining} dias restantes · {fmtNum(intel.simulations)} simulacoes
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Risk Matrix — visual overview */}
        <Card className="md:col-span-2">
          <CardContent className="p-5">
            <SL>Matriz de Risco — Probabilidade de Atingir Meta</SL>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={riskData} layout="vertical" margin={{ top: 5, right: 30, bottom: 5, left: 80 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fill: "#71717a", fontSize: 9 }}
                  tickFormatter={v => `${v}%`} />
                <YAxis type="category" dataKey="name" tick={{ fill: "#a1a1aa", fontSize: 11 }} width={80} />
                <Tooltip contentStyle={{ background: "#111113", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, color: "#fafafa", fontSize: 11 }}
                  formatter={(v: any) => [`${v}%`, "Probabilidade"]} />
                <ReferenceLine x={80} stroke="#22c55e" strokeDasharray="4 4" strokeOpacity={0.4} />
                <ReferenceLine x={50} stroke="#f59e0b" strokeDasharray="4 4" strokeOpacity={0.3} />
                <Bar dataKey="prob" radius={[0, 4, 4, 0]}>
                  {riskData.map((d, i) => (
                    <Cell key={i} fill={RISK_COLORS[d.risk] + "cc"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <div className="flex gap-4 mt-2 justify-center">
              {[{ c: "#22c55e", l: "> 80% Baixo" }, { c: "#f59e0b", l: "50-80% Moderado" }, { c: "#f97316", l: "20-50% Alto" }, { c: "#ef4444", l: "< 20% Critico" }].map(x => (
                <div key={x.l} className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full" style={{ background: x.c }} />
                  <span className="text-caption text-muted-foreground">{x.l}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── BLOCO 2: Monte Carlo Probability Bands ── */}
      <Card>
        <CardContent className="p-5">
          <SL>Monte Carlo — Distribuicao de Probabilidade ({fmtNum(intel.simulations)} simulacoes)</SL>
          <p className="text-caption text-muted-foreground mb-4">
            Cada meta foi simulada {fmtNum(intel.simulations)} vezes usando bootstrap dos dias uteis ja observados.
            A barra mostra a probabilidade de atingir a meta ate o fim do mes.
          </p>
          <div className="space-y-5">
            {metricOrder.map(m => mc[m] && (
              <ProbabilityBar key={m} metric={m} mc={mc[m]} />
            ))}
          </div>
        </CardContent>
      </Card>

      {/* ── BLOCO 3: Workflow Bottleneck ── */}
      <div className="grid md:grid-cols-2 gap-3">
        <Card>
          <CardContent className="p-5">
            <SL>Gargalo do Workflow</SL>
            {workflow.weakest_stage && (
              <div className="mb-4 p-3 rounded-lg" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.15)" }}>
                <p className="text-body font-semibold text-signal-danger">
                  Estagio mais atrasado: {workflow.weakest_stage.stage}
                </p>
                <p className="text-caption text-muted-foreground">
                  {workflow.weakest_stage.pct_meta}% da meta ({fmtNum(Math.round(workflow.weakest_stage.current))} de {fmtNum(workflow.weakest_stage.meta)})
                </p>
              </div>
            )}
            <div className="space-y-2">
              {workflow.stages.map(s => {
                const pct = Math.min(s.pct_meta, 100)
                const color = pct >= 80 ? "#22c55e" : pct >= 50 ? "#f59e0b" : "#ef4444"
                return (
                  <div key={s.key}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-caption font-medium">{s.stage}</span>
                      <span className="text-caption tabular-nums" style={{ color }}>{s.pct_meta}%</span>
                    </div>
                    <div className="h-2 bg-secondary rounded-full overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: color }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <SL>Taxas de Conversao do Funil</SL>
            {workflow.weakest_conversion && (
              <div className="mb-4 p-3 rounded-lg" style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.15)" }}>
                <p className="text-body font-semibold text-signal-warning">
                  Conversao mais fraca: {workflow.weakest_conversion.label}
                </p>
                <p className="text-caption text-muted-foreground">{workflow.weakest_conversion.rate}%</p>
              </div>
            )}
            <div className="space-y-4">
              {workflow.conversions.map(c => {
                const color = c.rate >= 30 ? "#22c55e" : c.rate >= 15 ? "#f59e0b" : "#ef4444"
                return (
                  <div key={c.label} className="flex items-center gap-3">
                    <span className="text-body w-40 truncate">{c.label}</span>
                    <div className="flex-1 h-2.5 bg-secondary rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${Math.min(c.rate, 100)}%`, background: color }} />
                    </div>
                    <span className="text-body font-bold tabular-nums w-14 text-right" style={{ color }}>{c.rate}%</span>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── BLOCO 4: Weekly Momentum ── */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center justify-between mb-3">
            <SL>Momentum Semanal</SL>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full" style={{ background: momentumInfo.color }} />
              <span className="text-body font-semibold" style={{ color: momentumInfo.color }}>
                {momentumInfo.label}
              </span>
            </div>
          </div>
          {weekData.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={220}>
                <ComposedChart data={weekData} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                  <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 10 }} />
                  <YAxis yAxisId="fat" orientation="left" tick={{ fill: "#71717a", fontSize: 9 }}
                    tickFormatter={v => `${v}k`} />
                  <YAxis yAxisId="count" orientation="right" tick={{ fill: "#71717a", fontSize: 9 }} />
                  <Tooltip contentStyle={{ background: "#111113", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, color: "#fafafa", fontSize: 11 }}
                    formatter={(v: any, n: any) => {
                      if (n === "fatK") return [`R$ ${v}k`, "Faturamento"]
                      return [v, n === "vendas" ? "Vendas" : n === "agendamentos" ? "Agend." : n === "leads" ? "Leads" : n]
                    }} />
                  <Bar yAxisId="fat" dataKey="fatK" fill="#e4e4e7" radius={[4, 4, 0, 0]} opacity={0.6} />
                  <Line yAxisId="count" type="monotone" dataKey="vendas" stroke="#22c55e" strokeWidth={2} dot={{ r: 3 }} />
                  <Line yAxisId="count" type="monotone" dataKey="agendamentos" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
                {weekData.map(w => (
                  <div key={w.label} className="text-center p-2 bg-secondary rounded-lg">
                    <p className="text-caption font-semibold">{w.label} ({w.days}d)</p>
                    <p className="text-caption tabular-nums">{fmt(w.faturamento)}</p>
                    <p className="text-caption tabular-nums text-muted-foreground">
                      {w.vendas}v · {w.agendamentos}a · {w.leads}l
                    </p>
                    {w.perdidos > 0 && (
                      <p className="text-caption text-signal-danger tabular-nums">{w.perdidos} perdidos</p>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-caption text-muted-foreground">Dados insuficientes para analise semanal</p>
          )}
        </CardContent>
      </Card>

      {/* ── BLOCO 5: Correlations ── */}
      {correlations.length > 0 && (
        <Card>
          <CardContent className="p-5">
            <SL>Correlacoes — Indicadores Antecedentes</SL>
            <p className="text-caption text-muted-foreground mb-3">
              Correlacoes entre metricas diarias. Valores proximos a 1.0 indicam forte relacao positiva.
            </p>
            <div className="space-y-2">
              {correlations.map(c => {
                const absCorr = Math.abs(c.correlation)
                const color = c.strength === "forte" ? "#22c55e" : c.strength === "moderada" ? "#f59e0b" : "#71717a"
                return (
                  <div key={c.pair} className="flex items-center gap-3">
                    <span className="text-body w-52 truncate">{c.pair}</span>
                    <div className="flex-1 h-2.5 bg-secondary rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${absCorr * 100}%`, background: color }} />
                    </div>
                    <span className="text-body font-bold tabular-nums w-14 text-right" style={{ color }}>
                      {c.correlation.toFixed(2)}
                    </span>
                    <span className="text-caption text-muted-foreground w-16">{c.strength}</span>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── BLOCO 6: Anomalias ── */}
      {anomalies.length > 0 && (
        <Card>
          <CardContent className="p-5">
            <SL>Anomalias Detectadas (Z-Score)</SL>
            <p className="text-caption text-muted-foreground mb-3">
              Dias com performance estatisticamente fora do padrao (|z| &gt; 2.0).
            </p>
            <div className="space-y-1.5">
              {anomalies.map((a, i) => {
                const color = a.type === "pico" ? "#22c55e" : "#ef4444"
                const icon = a.type === "pico" ? "+" : "-"
                return (
                  <div key={i} className="flex items-center gap-2 text-caption">
                    <span className="w-2 h-2 rounded-full" style={{ background: color }} />
                    <span className="font-medium w-10">{a.date}</span>
                    <span className="text-muted-foreground w-24">{METRIC_LABELS[a.metric]}</span>
                    <span className="tabular-nums font-medium" style={{ color }}>
                      {a.metric === "faturamento" ? fmt(a.value) : fmtNum(Math.round(a.value))}
                    </span>
                    <span className="text-muted-foreground">z={a.z_score.toFixed(1)}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-semibold ${
                      a.severity === "alto" ? "bg-signal-danger/10 text-signal-danger" : "bg-signal-warning/10 text-signal-warning"
                    }`}>
                      {a.severity}
                    </span>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Footer ── */}
      <p className="text-caption text-muted-foreground/40 text-center pb-4">
        Motor de Inteligencia · Monte Carlo ({fmtNum(intel.simulations)} sim.) · Gerado: {intel.generated_at.replace("T", " ").split(".")[0]} UTC
      </p>
    </div>
  )
}
