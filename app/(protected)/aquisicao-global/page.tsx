"use client"

import { useEffect, useState } from "react"
import {
  TrendingUp,
  TrendingDown,
  Minus,
  RefreshCw,
  Target,
  Wallet,
  Receipt,
  LineChart,
  Ticket,
  Banknote,
  Users,
  CreditCard,
  Tags,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { apiPyGet } from "@/lib/api-py"
import { DEFAULT_PERIOD } from "@/lib/metrics/types"
import { PageHeader } from "@/components/layout/page-header"
import { DrillDrawer } from "@/components/aquisicao/drill-drawer"
import { CATEGORIA, type Categoria, type Natureza } from "@/lib/types/categoria"
import { canonicalizarCloser } from "@/lib/types/roster"
import { canonicalizarProduto, PRODUTOS_CANONICOS, type ProdutoCanonico } from "@/lib/types/produto"
import { fmtDateShort } from "@/lib/format"
import { EVENTOS_MAIO_2026 } from "@/lib/eventos/maio-2026"
import { EmptyState } from "@/components/ui/empty-state"
import { BarRanking } from "@/components/aquisicao/bar-ranking"
import { PeriodPicker, PERIOD_PRESETS, periodLabel } from "@/components/ui/period-picker"
import { Funnel3D, type FunnelPhase } from "@/components/aquisicao/funnel-3d"
import { Gauge } from "@/components/aquisicao/gauge"
import { Sparkline } from "@/components/aquisicao/sparkline"

interface Row { valor: number; qtd: number }
interface ProdMetric { qtd: number; montante: number; receita: number; ticket_medio: number }
interface CacItem { valor: number | null; spend: number; qtd?: number; total_clientes?: number }
interface ApiResp {
  period: { start: string; end: string }
  previous_period: { start: string; end: string }
  total: number
  total_anterior: number
  delta_pct: number | null
  meta: number | null
  meta_pct: number | null
  meta_comercial?: number | null
  dias_restantes: number | null
  run_rate: number | null
  cash_collected: number
  ticket_medio_nova: number
  forecast_30d: { point: number; lower: number; upper: number; model: string | null; days: number } | null
  by_type: Array<Row & { tipo_venda: string; cash: number }>
  by_produto: Array<Row & { produto: string; cash: number }>
  by_closer: Array<Row & { closer: string }>
  by_closer_nova?: Array<Row & { closer: string }>
  by_source: Array<Row & { source_table: string }>
  by_forma_pagamento?: Array<Row & { forma: string; cash: number }>
  metricas_fundamentais: {
    renovacoes: ProdMetric
    vendas_novas: ProdMetric
    ascensoes: ProdMetric
    ingressos: ProdMetric
    cac: {
      global: CacItem
      vendas_novas: CacItem
      renovacoes: CacItem
    }
  }
  // Camada canonica de pre-processamento (decisao #12 do doc).
  // Categoria: Aquisicao/Renovacao/Ascensao · Natureza: Novo/Recorrente.
  categorias?: Record<
    "Aquisicao" | "Renovacao" | "Ascensao",
    ProdMetric & { montante_anterior?: number; delta_pct?: number | null }
  >
  natureza?: Record<"Novo" | "Recorrente", { montante: number; receita: number; qtd: number }>
  // Atribuicao de Aquisicao contra roster (Anexo A do spec v1.0)
  atribuicao_aquisicao?: Record<"atribuida" | "nao_atribuida", { qtd: number; montante: number }>
  // YoY — mesmo período ano anterior (spec §12.3)
  yoy?: {
    period: { start: string; end: string }
    total: number
    delta_pct: number | null
    por_categoria: Record<"Aquisicao" | "Renovacao" | "Ascensao", number>
  }
  // Tendência diária últimos 30 dias (sparkline)
  daily_trend?: Array<{ dia: string; montante: number; qtd: number }>
  // Funil CFO snippet (spec §14)
  funil_snippet?: {
    spend: number
    leads: number
    mqls: number
    agendamentos: number
    vendas_qtd: number
    cash: number
    nova_receita: number
    cac: number | null
    pct_cash_collected: number | null
    tx_leads_mql: number | null
    tx_venda_ag: number | null
  }
  // Aba Meta — progresso anual contra 60M (spec §13)
  meta_progresso?: {
    meta_anual: number
    realizado_ytd: number
    pct_meta: number
    gap: number
    alvo_ate_hoje: number | null
    pace: "adiantado" | "atrasado" | "no_alvo"
    pace_delta: number | null
    projecao_anual: number
    ritmo_necessario_mes: number
    dias_decorridos: number
    dias_ano: number
    meses_restantes: number
  }
}


const fmtDatePT = fmtDateShort
function fmtDateRangePT(start: string, end: string) {
  return `${fmtDatePT(start)} → ${fmtDatePT(end)}`
}

function fmtBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
}
function fmtBRLcompact(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${v.toFixed(0)}`
}

export default function AquisicaoGlobalPage() {
  const [periodo, setPeriodo] = useState<import("@/lib/metrics/types").PeriodKey>(DEFAULT_PERIOD)
  const [data, setData] = useState<ApiResp | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<AqTab>("visao")
  // Drill: usa a janela atual do payload (data.period). Categoria e Natureza
  // são mutuamente exclusivos — o drawer respeita o que veio inicial.
  const [drillCategoria, setDrillCategoria] = useState<Categoria | null>(null)
  const [drillNatureza, setDrillNatureza] = useState<Natureza | null>(null)
  const drillOpen = drillCategoria !== null || drillNatureza !== null
  function closeDrill() {
    setDrillCategoria(null)
    setDrillNatureza(null)
  }

  async function load() {
    setLoading(true); setError(null)
    try {
      // FastAPI (api/v2.py) — paralelo + cache; fallback pra route Next.js antiga
      // se a env var não estiver configurada (failsafe em prod).
      let j: ApiResp
      try {
        j = await apiPyGet<ApiResp>(`/aquisicao-global?periodo=${periodo}`)
      } catch {
        const r = await fetch(`/api/aquisicao_global?periodo=${periodo}`)
        j = await r.json()
        if (!r.ok) throw new Error((j as unknown as { error?: string }).error || "erro")
      }
      setData(j)
    } catch (e) {
      setError(e instanceof Error ? e.message : "erro")
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [periodo])  // eslint-disable-line react-hooks/exhaustive-deps

  // Guard: Number(undefined) = NaN propaga em Math.max e quebra width calc.
  const safeNum = (v: unknown) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }

  const totalOps = data ? data.by_type.reduce((s, r) => s + r.qtd, 0) : 0

  return (
    <div className="page-lit">
      <div aria-hidden className="page-glow" />
      <div aria-hidden className="page-grid" />
      <div className="relative z-10">
      <PageHeader>
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-8 py-3">
        <a href="/hub" className="text-[12px] text-zinc-500 transition-colors hover:text-zinc-200">
          Órbita
        </a>
        <span className="text-xs text-zinc-700">/</span>
        <span className="text-[12px] font-semibold tracking-tight text-zinc-200">Aquisição Global</span>

        <div className="ml-auto flex items-center gap-3">
          {data && (
            <div className="mr-1 flex items-center gap-4">
              <div className="text-right">
                <p className="text-sm font-bold tabular-nums text-zinc-100">{fmtBRLcompact(data.total)}</p>
                <p className="text-[9px] uppercase tracking-wide text-zinc-500">Consolidado</p>
              </div>
              {data.meta != null && (
                <div className="text-right">
                  <p className="text-sm font-bold tabular-nums text-zinc-100">{fmtBRLcompact(data.meta)}</p>
                  <p className="text-[9px] uppercase tracking-wide text-zinc-500">
                    Meta{data.meta_pct != null && (
                      <> · <span style={{ color: data.meta_pct * 100 >= 100 ? "#22c55e" : data.meta_pct * 100 >= 70 ? "#f59e0b" : "#ef4444" }}>{(data.meta_pct * 100).toFixed(0)}%</span></>
                    )}
                  </p>
                </div>
              )}
              <div className="text-right">
                <p className="text-sm font-bold tabular-nums text-zinc-100">{fmtBRLcompact(data.cash_collected)}</p>
                <p className="text-[9px] uppercase tracking-wide text-zinc-500">Cash</p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold tabular-nums text-zinc-100">{totalOps}</p>
                <p className="text-[9px] uppercase tracking-wide text-zinc-500">Ops</p>
              </div>
              <div className="mx-1 h-8 w-px bg-white/[0.08]" />
            </div>
          )}
          <PeriodPicker
            value={periodo}
            onChange={setPeriodo}
            allow={PERIOD_PRESETS.analytics}
          />
          <button
            onClick={load}
            disabled={loading}
            className="rounded p-1.5 text-zinc-600 transition-colors hover:bg-white/[0.04] hover:text-zinc-300 disabled:opacity-50"
            title="Recarregar"
            aria-label="Recarregar dados"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        </div>
      </PageHeader>

      <div className="mx-auto max-w-[1440px] px-8 py-6">
      <p className="text-[12.5px] text-zinc-500">
        Receita consolidada do Grupo Órbita — Vendas Novas, Ascensões e Renovações.
      </p>
      {data && (
        <p className="mt-1 text-[11.5px] tabular-nums text-zinc-600">
          <span className="text-zinc-500">{fmtDateRangePT(data.period.start, data.period.end)}</span>
          {data.total_anterior > 0 && (
            <> · vs <span className="text-zinc-500">{fmtDateRangePT(data.previous_period.start, data.previous_period.end)}</span></>
          )}
          {data.dias_restantes !== null && data.dias_restantes > 0 && (
            <> · {data.dias_restantes} dias úteis restantes no mês</>
          )}
        </p>
      )}
      <div className="my-6 border-b border-white/[0.06]" />

      {error && (
        <EmptyState tone="error" size="inline" className="mb-6">
          Erro: {error}
        </EmptyState>
      )}

      {data && (
        <div className="space-y-8">
          <TabBar tab={tab} onChange={setTab} />

          {tab === "visao" && (() => {
            const dt = data.daily_trend ?? []
            const sparkReceita = dt.map((d) => ({ x: d.dia, y: d.montante }))
            const metaPct = data.meta_pct != null ? data.meta_pct * 100 : null
            const cac = data.metricas_fundamentais?.cac?.global?.valor ?? null
            const recorrente = data.natureza?.Recorrente?.montante ?? 0
            const recPct = data.total > 0 ? (recorrente / data.total) * 100 : null
            const signal = (p: number) => p >= 100 ? "#22c55e" : p >= 70 ? "#f59e0b" : "#ef4444"

            // Eventos (FC09+Mansão) — stream separado da planilha OPS, ausente do
            // hub e de eventos_compradores. Só agrega quando a janela CONTÉM maio/26
            // inteiro (snapshot é total do mês, sem quebra diária → não rateamos).
            const EV = EVENTOS_MAIO_2026
            const coversMay = data.period.start <= "2026-05-01" && data.period.end >= "2026-05-31"
            const consolidado = data.total + (coversMay ? EV.total : 0)


            // Insights narrativos — texto acionável derivado dos dados reais do período.
            const topCloser = (() => {
              const agg = new Map<string, { valor: number; qtd: number }>()
              for (const r of data.by_closer) {
                const canon = canonicalizarCloser(r.closer, { incluirEx: true })
                if (!canon) continue
                const cur = agg.get(canon) ?? { valor: 0, qtd: 0 }
                cur.valor += Number(r.valor) || 0
                cur.qtd += r.qtd
                agg.set(canon, cur)
              }
              return [...agg.entries()].sort((a, b) => b[1].valor - a[1].valor)[0] ?? null
            })()
            const gapMeta = data.meta != null ? Math.max(data.meta - data.total, 0) : 0
            const ritmoNec = data.meta != null && data.dias_restantes ? gapMeta / data.dias_restantes : null
            const paceWord = metaPct == null ? "Sem meta" : metaPct >= 100 ? "Meta batida" : metaPct >= 70 ? "No ritmo" : "Abaixo do ritmo"
            const catEntries: ReadonlyArray<readonly [string, { montante: number; qtd: number }]> = data.categorias
              ? [["Aquisição", data.categorias.Aquisicao], ["Ascensão", data.categorias.Ascensao], ["Renovação", data.categorias.Renovacao]]
              : []
            const topCat = [...catEntries].sort((a, b) => b[1].montante - a[1].montante)[0] ?? null
            const yoyDelta = data.yoy?.delta_pct ?? null
            const insights = [
              topCloser ? {
                kind: "Destaque", color: "#22c55e",
                title: `${topCloser[0]} lidera`,
                text: `${fmtBRLcompact(topCloser[1].valor)} em ${topCloser[1].qtd} ${topCloser[1].qtd === 1 ? "venda" : "vendas"}${data.total > 0 ? ` · ${((topCloser[1].valor / data.total) * 100).toFixed(0)}% do faturamento` : ""}.`,
              } : null,
              data.meta != null ? {
                kind: "Atenção", color: "#fb923c",
                title: paceWord,
                text: `${metaPct != null ? `${metaPct.toFixed(0)}% da meta` : "—"}${gapMeta > 0 ? ` · faltam ${fmtBRLcompact(gapMeta)}` : " · meta atingida"}${ritmoNec != null && gapMeta > 0 ? ` em ${data.dias_restantes}d úteis (${fmtBRLcompact(ritmoNec)}/dia)` : ""}.`,
              } : (recPct != null ? {
                kind: "Atenção", color: "#fb923c",
                title: "Recorrência",
                text: `${recPct.toFixed(0)}% da receita é recorrente (${fmtBRLcompact(recorrente)}).`,
              } : null),
              yoyDelta != null ? {
                kind: "Prioridade", color: "#22d3ee",
                title: yoyDelta >= 0 ? "Crescendo vs ano anterior" : "Recuo vs ano anterior",
                text: `Faturamento ${yoyDelta >= 0 ? "+" : ""}${(yoyDelta * 100).toFixed(0)}% vs mesmo período do ano passado${data.yoy ? ` (${fmtBRLcompact(data.yoy.total)})` : ""}.`,
              } : (topCat ? {
                kind: "Prioridade", color: "#22d3ee",
                title: `${topCat[0]} concentra a receita`,
                text: `${data.total > 0 ? `${((topCat[1].montante / data.total) * 100).toFixed(0)}% do faturamento` : "—"} (${fmtBRLcompact(topCat[1].montante)}) · ${topCat[1].qtd} ${topCat[1].qtd === 1 ? "operação" : "operações"}.`,
              } : null),
            ].filter(Boolean) as Array<{ kind: string; title: string; text: string; color: string }>

            return (
              <div className="space-y-4">

                {/* Row 1: Hero (8col) + Gauge (4col) */}
                <div className="grid grid-cols-12 gap-4">
                  {/* Hero */}
                  <div className="col-span-12 rounded-2xl border border-white/[0.07] p-6 lg:col-span-8" style={{ background: "rgba(255,255,255,.022)" }}>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Receita consolidada · {periodo === "mtd" ? "Mês até hoje" : periodLabel(periodo)}</p>
                    <div className="mt-2.5 flex items-end gap-4">
                      <span className="text-[42px] font-bold leading-none tracking-tight tabular-nums text-zinc-50">{fmtBRL(data.total)}</span>
                      {data.delta_pct !== null && <Delta pct={data.delta_pct} />}
                    </div>
                    <p className="mt-2 text-[12px] text-zinc-500">
                      vs período anterior: <span className="tabular-nums text-zinc-400">{fmtBRLcompact(data.total_anterior)}</span>
                      {data.dias_restantes != null && data.dias_restantes > 0 && (
                        <> · faltam {data.dias_restantes} dias úteis no mês</>
                      )}
                    </p>
                    {/* Progress bar */}
                    {data.meta != null && (
                      <div className="mt-4">
                        <div className="h-[7px] overflow-hidden rounded-full" style={{ background: "rgba(255,255,255,.07)" }}>
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${Math.min(100, (data.meta_pct ?? 0) * 100)}%`, background: signal(metaPct ?? 0) }}
                          />
                        </div>
                        <div className="mt-1.5 flex justify-between text-[10.5px] tabular-nums text-zinc-500">
                          <span>{metaPct != null ? `${metaPct.toFixed(1).replace(".", ",")}% da meta atingida` : "—"}</span>
                          <span>faltam {fmtBRLcompact(Math.max((data.meta ?? 0) - data.total, 0))} · meta {fmtBRLcompact(data.meta)}</span>
                        </div>
                      </div>
                    )}
                    {/* Eventos (FC09+Mansão) — agrega ao consolidado quando a janela cobre maio/26.
                        Stream separado (planilha OPS), por isso somado e rotulado, sem dupla contagem. */}
                    {coversMay && (
                      <a
                        href="/eventos"
                        className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border px-3.5 py-2.5 transition-colors hover:border-amber-400/40"
                        style={{ background: "rgba(245,158,11,.05)", borderColor: "rgba(245,158,11,.20)" }}
                      >
                        <Ticket className="h-4 w-4 text-amber-300" />
                        <span className="text-[12px] font-bold tabular-nums text-amber-200">+ {fmtBRLcompact(EV.total)}</span>
                        <span className="text-[11px] font-semibold text-amber-100/80">Eventos · {EV.evento}</span>
                        <span className="text-[10.5px] text-zinc-500">{EV.clientes} contratos · snapshot {EV.fonte} · {EV.periodo}</span>
                        <span className="ml-auto text-[11px] tabular-nums text-zinc-400">consolidado <span className="font-bold text-zinc-100">{fmtBRL(consolidado)}</span></span>
                      </a>
                    )}
                    {/* Unit split — categorias reais (clicável → drill por categoria) */}
                    {data.categorias && (
                      <div className="mt-4 grid grid-cols-3 gap-3">
                        {[
                          { label: "Aquisição", m: data.categorias.Aquisicao, color: "#10b981", cat: CATEGORIA.AQUISICAO },
                          { label: "Ascensão",  m: data.categorias.Ascensao,  color: "#f59e0b", cat: CATEGORIA.ASCENSAO },
                          { label: "Renovação", m: data.categorias.Renovacao, color: "#0ea5e9", cat: CATEGORIA.RENOVACAO },
                        ].map((u) => (
                          <button
                            key={u.label}
                            onClick={() => setDrillCategoria(u.cat)}
                            className="rounded-xl border border-white/[0.07] p-3 text-left transition-all hover:border-white/[0.2]"
                            style={{ background: "rgba(255,255,255,.015)" }}
                          >
                            <div className="flex items-center gap-2">
                              <span className="h-2 w-2 rounded-sm" style={{ background: u.color }} />
                              <span className="text-[11px] font-semibold text-zinc-400">{u.label}</span>
                              <span className="ml-auto font-mono text-[10px] text-zinc-600">{data.total > 0 ? `${((u.m.montante / data.total) * 100).toFixed(0)}%` : "—"}</span>
                            </div>
                            <div className="mt-2 text-[18px] font-bold tabular-nums text-zinc-100">{fmtBRLcompact(u.m.montante)}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Gauge */}
                  <div className="col-span-12 flex flex-col items-center rounded-2xl border border-white/[0.07] p-5 lg:col-span-4" style={{ background: "rgba(255,255,255,.022)" }}>
                    <p className="self-start text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Atingimento da meta</p>
                    <div className="mt-2 flex justify-center">
                      {metaPct != null ? (
                        <Gauge pct={metaPct} sub={data.meta ? `meta ${fmtBRLcompact(data.meta)}` : undefined} size={178} />
                      ) : (
                        <div className="py-10 text-center text-[12px] text-zinc-600">Meta não definida para o período.</div>
                      )}
                    </div>
                    <div className="mt-auto w-full border-t border-white/[0.06] pt-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <div className="text-[9.5px] uppercase tracking-wider text-zinc-600">Run-rate / dia</div>
                          <div className="mt-1 text-[18px] font-bold tabular-nums text-zinc-100">{data.run_rate ? fmtBRLcompact(data.run_rate) : "—"}</div>
                          <div className="text-[10.5px] text-zinc-600">{data.dias_restantes != null ? `${data.dias_restantes}d restantes` : ""}</div>
                        </div>
                        <div>
                          <div className="text-[9.5px] uppercase tracking-wider text-zinc-600">Falta pra meta</div>
                          <div className="mt-1 text-[18px] font-bold tabular-nums text-zinc-100">{data.meta != null ? fmtBRLcompact(Math.max(data.meta - data.total, 0)) : "—"}</div>
                          <div className="text-[10.5px] text-zinc-600">{data.meta != null && data.dias_restantes ? `${fmtBRLcompact(Math.max(data.meta - data.total, 0) / data.dias_restantes)}/dia` : ""}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Row 2: Velocity band — 5 stats */}
                <div className="rounded-2xl border border-white/[0.07]" style={{ background: "rgba(255,255,255,.022)" }}>
                  <div className="grid grid-cols-2 divide-x divide-white/[0.07] sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      { l: "Ritmo atual",     v: metaPct != null && data.dias_restantes != null ? (metaPct > 0 ? `${metaPct.toFixed(0)}%` : "—") : "—", s: "meta atingida", c: signal(metaPct ?? 0) },
                      { l: "Run-rate médio",  v: data.run_rate ? `${fmtBRLcompact(data.run_rate)}/dia` : "—", s: "por dia útil" },
                      { l: "Gap restante",    v: data.meta != null ? fmtBRLcompact(Math.max(data.meta - data.total, 0)) : "—", s: data.dias_restantes != null ? `em ${data.dias_restantes} dias úteis` : "meta não definida", c: "#fbbf24" },
                      { l: "Precisamos",      v: data.meta != null && data.dias_restantes ? `${fmtBRLcompact(Math.max(data.meta - data.total, 0) / data.dias_restantes)}/dia` : "—", s: "pra bater a meta" },
                      { l: "Cash collected",  v: fmtBRLcompact(data.cash_collected), s: data.total > 0 ? `${((data.cash_collected / data.total) * 100).toFixed(0)}% do faturado` : "—" },
                    ].map((it) => (
                      <div key={it.l} className="p-5">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">{it.l}</p>
                        <p className="mt-2 text-[17px] font-bold tabular-nums text-zinc-100" style={it.c ? { color: it.c } : undefined}>{it.v}</p>
                        <p className="mt-0.5 text-[10.5px] text-zinc-500">{it.s}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Row 3: 4 KPI cards full-width */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  {[
                    { label: "CAC consolidado", value: cac != null && cac > 0 ? fmtBRL(cac) : "—", sub: "custo por cliente", spark: null as typeof sparkReceita | null, sparkColor: "#22c55e" },
                    { label: "Recorrência",      value: recPct != null ? `${recPct.toFixed(0)}%` : "—", sub: data.natureza ? `${fmtBRLcompact(recorrente)} recorrente` : "", spark: null, sparkColor: "#0ea5e9" },
                    { label: "Leads · período",  value: data.funil_snippet?.leads ? data.funil_snippet.leads.toLocaleString("pt-BR") : "—", sub: data.funil_snippet?.mqls ? `MQL ${data.funil_snippet.mqls.toLocaleString("pt-BR")}` : "", spark: null, sparkColor: "#a1a1aa" },
                    { label: "Receita · período", value: fmtBRLcompact(data.total), sub: `${totalOps} operações`, spark: sparkReceita, sparkColor: "#a1a1aa" },
                  ].map((k) => (
                    <div key={k.label} className="rounded-2xl border border-white/[0.07] p-[18px]" style={{ background: "rgba(255,255,255,.022)" }}>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">{k.label}</p>
                      <div className="mt-2.5 flex items-end justify-between gap-2">
                        <span className="text-[26px] font-bold leading-none tracking-tight tabular-nums text-zinc-50">{k.value}</span>
                        {k.spark && k.spark.length > 1 && (
                          <Sparkline data={k.spark} width={64} height={28} stroke={k.sparkColor} fill={`${k.sparkColor}22`} />
                        )}
                      </div>
                      {k.sub && <p className="mt-1.5 text-[11px] text-zinc-500">{k.sub}</p>}
                    </div>
                  ))}
                </div>

                {/* Row 4: Insights narrativos — leitura acionável do período (closer líder,
                    ritmo de meta, tendência). Texto derivado dos dados reais já carregados. */}
                {insights.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    {insights.map((ins) => (
                      <div
                        key={ins.kind}
                        className="rounded-2xl border p-4"
                        style={{ background: "rgba(255,255,255,.022)", borderColor: "rgba(255,255,255,.07)", borderTopWidth: 2, borderTopColor: `${ins.color}55` }}
                      >
                        <div className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: ins.color }}>{ins.kind}</div>
                        <div className="mt-1.5 text-[15px] font-bold leading-tight text-zinc-100">{ins.title}</div>
                        <div className="mt-2 text-[12px] leading-snug text-zinc-400">{ins.text}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })()}

          {/* CRO · Comercial — meta de vendas novas (Aquisição) */}
          {tab === "cro" && data.categorias && (() => {
            const aq = data.categorias.Aquisicao
            return (
              <div className="space-y-4">
                <MetaUnitView
                  title="CRO · Comercial — Meta do mês"
                  subtitle="Vendas novas (Aquisição) fechadas pelos closers"
                  meta={data.meta_comercial ?? null}
                  montante={aq.montante}
                  receita={aq.receita}
                  qtd={aq.qtd}
                  color="#10b981"
                  diasRestantes={data.dias_restantes}
                />
                {/* Quebra por closer (vendas novas) — inclui 'Não atribuído' p/ reconciliar com o total */}
                {data.by_closer_nova && data.by_closer_nova.length > 0 && (
                  <section aria-labelledby="h-cro-closer">
                    <SectionHeader id="h-cro-closer" label="Por closer" hint="Vendas novas fechadas no período" />
                    <BarRanking
                      title="Por closer"
                      icon={<Users className="h-3 w-3" />}
                      items={data.by_closer_nova.map((c) => ({ label: c.closer, valor: c.valor, qtd: c.qtd }))}
                    />
                  </section>
                )}
              </div>
            )
          })()}

          {/* COO · Produto — meta de Ascensão + Renovação (CS) + detalhamento */}
          {tab === "coo" && data.categorias && (() => {
            const asc = data.categorias.Ascensao
            const ren = data.categorias.Renovacao
            const metaProduto = data.meta != null && data.meta_comercial != null
              ? Math.max(data.meta - data.meta_comercial, 0) : null
            const detalhe = [
              { label: "Ascensão", m: asc, color: "#f59e0b", sub: "sobe de tier" },
              { label: "Renovação", m: ren, color: "#0ea5e9", sub: "mesmo tier" },
            ]
            return (
              <div className="space-y-4">
                <MetaUnitView
                  title="COO · Produto — Meta do mês"
                  subtitle="Ascensão + Renovação (CS / Guardiãs) · meta derivada (total − comercial)"
                  meta={metaProduto}
                  montante={asc.montante + ren.montante}
                  receita={asc.receita + ren.receita}
                  qtd={asc.qtd + ren.qtd}
                  color="#0ea5e9"
                  diasRestantes={data.dias_restantes}
                />
                {/* Detalhamento por tipo */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {detalhe.map((d) => (
                    <div key={d.label} className="rounded-2xl border border-white/[0.07] p-4" style={{ background: "rgba(255,255,255,.022)", borderTopWidth: 2, borderTopColor: `${d.color}55` }}>
                      <div className="text-[11px] font-semibold text-zinc-300">{d.label} <span className="text-zinc-600">· {d.sub}</span></div>
                      <div className="mt-2 grid grid-cols-2 gap-3">
                        <div>
                          <div className="text-[9px] uppercase tracking-wider text-zinc-600">Montante</div>
                          <div className="text-[20px] font-bold tabular-nums text-zinc-50">{fmtBRLcompact(d.m.montante)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase tracking-wider text-zinc-600">Receita</div>
                          <div className="text-[20px] font-bold tabular-nums text-zinc-200">{fmtBRLcompact(d.m.receita)}</div>
                        </div>
                      </div>
                      <div className="mt-1 text-[10.5px] text-zinc-600">{d.m.qtd} operações · ticket {fmtBRLcompact(d.m.ticket_medio)}</div>
                    </div>
                  ))}
                </div>
                {/* Detalhamento por produto (mix do período) */}
                {data.by_produto && data.by_produto.length > 0 && (
                  <section aria-labelledby="h-coo-prod">
                    <SectionHeader id="h-coo-prod" label="Mix de produtos" hint="Montante por produto no período" />
                    <BarRanking
                      title="Por produto"
                      icon={<Tags className="h-3 w-3" />}
                      items={(() => {
                        // Agrega por produto CANÔNICO (junta variantes: "PDA Pro"/"PDA PRO",
                        // "Aurora"→AUR) — senão o mix aparece fragmentado.
                        const agg = new Map<string, { valor: number; qtd: number }>()
                        for (const p of data.by_produto) {
                          const label = canonicalizarProduto(p.produto) ?? "Outros"
                          const cur = agg.get(label) ?? { valor: 0, qtd: 0 }
                          cur.valor += p.valor; cur.qtd += p.qtd
                          agg.set(label, cur)
                        }
                        return [...agg.entries()]
                          .map(([label, v]) => ({ label, valor: v.valor, qtd: v.qtd }))
                          .sort((a, b) => b.valor - a.valor)
                      })()}
                    />
                  </section>
                )}
              </div>
            )
          })()}

          {tab === "receita" && (
            <>
          {/* Consolidado — meta total vs montante & receita (mesmo padrão de CRO/COO) */}
          <MetaUnitView
            title="Consolidado — Meta do mês"
            subtitle="Receita Global (Comercial + Produto) — Vendas Novas, Ascensões e Renovações"
            meta={data.meta}
            montante={data.total}
            receita={data.cash_collected}
            qtd={totalOps}
            color="#818cf8"
            diasRestantes={data.dias_restantes}
          />
          <div className="my-4" />
          <section aria-labelledby="h-rankings">
            <SectionHeader id="h-rankings" label="Rankings" hint="Top contribuintes do período" />
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <BarRanking
                title="Top closers"
                icon={<Users className="h-3 w-3" />}
                items={(() => {
                  // Agrupa por nome canônico (resolve aliases "Helena" → "Helena Bracco")
                  // e filtra fora não-closers (Slack handles, Órbita Suporte, etc.).
                  const agg = new Map<string, { valor: number; qtd: number }>()
                  for (const r of data.by_closer) {
                    const canon = canonicalizarCloser(r.closer, { incluirEx: true })
                    if (!canon) continue
                    const cur = agg.get(canon) ?? { valor: 0, qtd: 0 }
                    cur.valor += Number(r.valor) || 0
                    cur.qtd += r.qtd
                    agg.set(canon, cur)
                  }
                  return [...agg.entries()]
                    .sort((a, b) => b[1].valor - a[1].valor)
                    .map(([nome, v]) => ({
                      label: nome,
                      valor: v.valor,
                      qtd: v.qtd,
                      sub: data.total > 0 ? `${((v.valor / data.total) * 100).toFixed(1)}%` : undefined,
                    }))
                })()}
                fmtValor={(v) => fmtBRLcompact(v)}
                highlightColor="bg-cyan-400/80"
                emptyMessage="Nenhum closer oficial registrado neste período."
              />
              <BarRanking
                title="Top categorias de venda"
                icon={<Tags className="h-3 w-3" />}
                items={data.by_type.map((r) => ({
                  label: r.tipo_venda,
                  valor: Number(r.valor),
                  qtd: r.qtd,
                  sub: data.total > 0 ? `${((Number(r.valor) / data.total) * 100).toFixed(1)}%` : undefined,
                }))}
                fmtValor={(v) => fmtBRLcompact(v)}
                highlightColor="bg-emerald-400/80"
              />
              <BarRanking
                title="Top formas de pagamento"
                icon={<CreditCard className="h-3 w-3" />}
                items={(data.by_forma_pagamento ?? []).map((r) => ({
                  label: r.forma,
                  valor: Number(r.valor),
                  qtd: r.qtd,
                  sub: data.total > 0 ? `${((Number(r.valor) / data.total) * 100).toFixed(1)}%` : undefined,
                }))}
                fmtValor={(v) => fmtBRLcompact(v)}
                highlightColor="bg-violet-400/80"
                emptyMessage="Backend pendente — disponível após deploy."
              />
            </div>
          </section>



          {/* ═══════════════════════════════════════════════════════════ */}
          {/* Nível 4 — PRODUTO                                             */}
          {/* 3 canônicos (PDA STARTER · PDA PRO · AUR) com totais.         */}
          {/* ═══════════════════════════════════════════════════════════ */}
          {data.by_produto.length > 0 && (() => {
            // Agrega por canonico: resolve aliases (Aurora→AUR, Mentoria
            // Anual→PDA PRO, etc.) e soma valores. Mantém uma linha "Outros"
            // pra entries não-mapeadas, com visual atenuado.
            const agg = new Map<ProdutoCanonico | "Outros", { qtd: number; valor: number; cash: number; raw: string[] }>()
            for (const r of data.by_produto) {
              const canon = canonicalizarProduto(r.produto) ?? "Outros"
              const cur = agg.get(canon) ?? { qtd: 0, valor: 0, cash: 0, raw: [] }
              cur.qtd += r.qtd
              cur.valor += Number(r.valor) || 0
              cur.cash += Number(r.cash) || 0
              if (!cur.raw.includes(r.produto)) cur.raw.push(r.produto)
              agg.set(canon, cur)
            }
            // Ordem fixa dos canônicos + "Outros" no fim (se houver)
            const ordered: Array<[ProdutoCanonico | "Outros", { qtd: number; valor: number; cash: number; raw: string[] }]> = []
            for (const k of PRODUTOS_CANONICOS) {
              const v = agg.get(k)
              if (v && v.qtd > 0) ordered.push([k, v])
            }
            const outros = agg.get("Outros")
            if (outros && outros.qtd > 0) ordered.push(["Outros", outros])
            const maxValor = Math.max(...ordered.map(([, v]) => v.valor), 0)
            return (
              <section aria-labelledby="h-produto">
                <SectionHeader id="h-produto" label="Volume por produto" hint="Agregado nos 3 tiers canônicos" />
                <div className="overflow-hidden rounded-xl border border-white/[0.06]">
                  <table className="w-full">
                    <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                      <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                        <th className="px-4 py-2 text-left">Produto</th>
                        <th className="px-3 py-2 text-right">Vendas</th>
                        <th className="px-3 py-2 text-right">Faturamento</th>
                        <th className="px-3 py-2 text-right">Cash</th>
                        <th className="px-3 py-2 text-right">% do total</th>
                        <th className="px-3 py-2"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {ordered.map(([nome, v]) => {
                        const w = maxValor > 0 ? (v.valor / maxValor) * 100 : 0
                        const pct = data.total > 0 ? (v.valor / data.total) * 100 : 0
                        const isOutros = nome === "Outros"
                        return (
                          <tr
                            key={nome}
                            className="border-b border-white/[0.04] last:border-0 transition-colors hover:bg-white/[0.02]"
                          >
                            <td className={`px-4 py-3 text-[13px] font-medium ${isOutros ? "text-zinc-500" : "text-zinc-200"}`}>
                              {nome}
                              {isOutros && (
                                <span className="ml-2 text-[10px] text-zinc-600" title={v.raw.join(", ")}>
                                  ({v.raw.length} {v.raw.length === 1 ? "variação" : "variações"})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right text-[12px] tabular-nums text-zinc-400">{v.qtd}</td>
                            <td className="px-3 py-3 text-right text-[13px] font-semibold tabular-nums text-zinc-100">{fmtBRLcompact(v.valor)}</td>
                            <td className="px-3 py-3 text-right text-[12px] tabular-nums text-zinc-500">{fmtBRLcompact(v.cash)}</td>
                            <td className="px-3 py-3 text-right text-[11.5px] tabular-nums text-zinc-500">{pct.toFixed(1).replace(".", ",")}%</td>
                            <td className="w-32 px-3 py-3">
                              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.04]">
                                <div className={`h-full ${isOutros ? "bg-zinc-600/40" : "bg-cyan-400/70"}`} style={{ width: `${w}%` }} />
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )
          })()}

          {/* ═══════════════════════════════════════════════════════════ */}
          {/* Nível 5 — EFICIÊNCIA OPERACIONAL                              */}
          {/* CAC + Atribuição (cobertura do roster) + Funil (CFO).          */}
          {/* ═══════════════════════════════════════════════════════════ */}
            </>
          )}

          {tab === "funil" && (
            <>
          {(data.metricas_fundamentais?.cac || data.atribuicao_aquisicao || data.funil_snippet) && (
            <section aria-labelledby="h-eficiencia">
              <SectionHeader id="h-eficiencia" label="Eficiência operacional" hint="Custo, cobertura e funil" />

              {/* CAC */}
              {data.metricas_fundamentais?.cac && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <CacCard
                    label="CAC Global"
                    tint="244, 63, 94"
                    cac={data.metricas_fundamentais.cac.global}
                    sub={`${data.metricas_fundamentais.cac.global.total_clientes ?? 0} clientes · ${fmtBRLcompact(data.metricas_fundamentais.cac.global.spend)} em ads`}
                  />
                  <CacCard
                    label="CAC · Vendas Novas"
                    tint="6, 182, 212"
                    cac={data.metricas_fundamentais.cac.vendas_novas}
                    sub={`${data.metricas_fundamentais.cac.vendas_novas.qtd ?? 0} vendas novas`}
                  />
                  <CacCard
                    label="CAC · Renovações"
                    tint="16, 185, 129"
                    cac={data.metricas_fundamentais.cac.renovacoes}
                    sub={`${data.metricas_fundamentais.cac.renovacoes.qtd ?? 0} renovações`}
                  />
                </div>
              )}

              {/* Atribuição + Funil lado-a-lado */}
              {(data.atribuicao_aquisicao || data.funil_snippet) && (
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.atribuicao_aquisicao && (
                    <AtribuicaoCard a={data.atribuicao_aquisicao} />
                  )}
                  {data.funil_snippet && <FunilCard f={data.funil_snippet} />}
                </div>
              )}
            </section>
          )}

          {/* ═══════════════════════════════════════════════════════════ */}
          {/* Funil de aquisição (3D)                                       */}
          {/* Fases reais do funil_snippet: Leads → MQL → Agend. → Vendas.  */}
          {/* Topo do protótipo (impressões/cliques/SQL) omitido — sem fonte.*/}
          {/* ═══════════════════════════════════════════════════════════ */}
          {data.funil_snippet && (() => {
            const f = data.funil_snippet
            const phases: FunnelPhase[] = []
            if (f.leads > 0) phases.push({ name: "Leads", value: f.leads, sub: "formulários + tráfego", color: "#52525b" })
            if (f.mqls > 0) phases.push({ name: "MQL", value: f.mqls, sub: "qualificados", color: "#4338ca" })
            if (f.agendamentos > 0) phases.push({ name: "Agendamentos", value: f.agendamentos, sub: "reuniões marcadas", color: "#6366f1" })
            if (f.vendas_qtd > 0) phases.push({ name: "Vendas", value: f.vendas_qtd, sub: `novos clientes · ${fmtBRLcompact(f.nova_receita)}`, color: "#16a34a" })
            if (phases.length < 2) return null
            return (
              <section aria-labelledby="h-funil-3d">
                <SectionHeader id="h-funil-3d" label="Funil de aquisição" hint="Leads → venda · passe o mouse para isolar uma fase" />
                <div className="rounded-2xl border border-white/[0.06] bg-card/40 px-4 pb-4 pt-6">
                  <div className="mb-2 flex flex-wrap items-center justify-end gap-2 px-2">
                    <span className="rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1 text-[11px] text-zinc-400">
                      {phases.length} fases com dado real
                    </span>
                    <span className="rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1 text-[11px] text-zinc-400">
                      Investimento {fmtBRLcompact(f.spend)}
                    </span>
                  </div>
                  <Funnel3D phases={phases} />
                  <p className="mt-2 px-2 text-[10.5px] text-zinc-600">
                    Fases de topo do protótipo (impressões, cliques, visitantes, SQL) ficam de fora até haver fonte atribuível.
                  </p>
                </div>
              </section>
            )
          })()}

            </>
          )}

        </div>
      )}
      </div>

      {/* Drill por categoria OU natureza — janela = período atual (data.period). */}
      {data && (
        <DrillDrawer
          open={drillOpen}
          onClose={closeDrill}
          inicio={data.period.start}
          fim={data.period.end}
          label={`${data.period.start} → ${data.period.end}`}
          initialCategoria={drillCategoria}
          initialNatureza={drillNatureza}
        />
      )}
      </div>
    </div>
  )
}

function Delta({ pct }: { pct: number }) {
  const positive = pct > 0.01
  const negative = pct < -0.01
  const Icon = positive ? TrendingUp : negative ? TrendingDown : Minus
  const color = positive ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/20"
              : negative ? "text-rose-300 bg-rose-500/10 border-rose-500/20"
              : "text-zinc-400 bg-white/[0.04] border-white/[0.06]"
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold tabular-nums ${color}`}>
      <Icon className="h-3 w-3" />
      {pct > 0 ? "+" : ""}{(pct * 100).toFixed(1)}%
    </span>
  )
}

function YoYBadge({
  deltaPct,
  valorAnterior,
  periodoAtual,
}: {
  deltaPct: number
  valorAnterior: number
  periodoAtual: number
}) {
  const positivo = deltaPct >= 0
  const color = positivo ? "#10b981" : "#f43f5e"
  const Icon = positivo ? TrendingUp : TrendingDown
  return (
    <div className="mt-2 inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
      <Icon className="size-3" style={{ color }} />
      <span style={{ color }} className="font-semibold tabular-nums">
        {positivo ? "+" : ""}
        {(deltaPct * 100).toFixed(1)}%
      </span>
      <span>
        vs ano anterior · <span className="font-mono">{fmtBRLcompact(valorAnterior)}</span>
        {periodoAtual > 0 && valorAnterior > 0 && (
          <span className="ml-1 text-muted-foreground/60">
            ({fmtBRLcompact(periodoAtual)} agora)
          </span>
        )}
      </span>
    </div>
  )
}

// Visão de meta por unidade (CRO/Comercial, COO/Produto): gauge + Montante & Receita
// + progresso vs meta. Montante = faturamento bruto; Receita = cash collected.
function MetaUnitView({ title, subtitle, meta, montante, receita, qtd, color, diasRestantes }: {
  title: string
  subtitle?: string
  meta: number | null
  montante: number
  receita: number
  qtd: number
  color: string
  diasRestantes: number | null
}) {
  const pct = meta && meta > 0 ? (montante / meta) * 100 : null
  const gap = meta != null ? Math.max(meta - montante, 0) : 0
  const ritmoNec = meta != null && diasRestantes ? gap / diasRestantes : null
  return (
    <div className="rounded-2xl border border-white/[0.07] p-6" style={{ background: "rgba(255,255,255,.022)", borderTopWidth: 2, borderTopColor: `${color}66` }}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color }}>{title}</p>
      {subtitle && <p className="mt-0.5 text-[12px] text-zinc-500">{subtitle}</p>}
      <div className="mt-5 grid grid-cols-12 items-center gap-6">
        <div className="col-span-12 flex justify-center sm:col-span-4">
          {pct != null ? (
            <Gauge pct={pct} sub={meta ? `meta ${fmtBRLcompact(meta)}` : undefined} size={168} />
          ) : (
            <div className="py-8 text-center text-[12px] text-zinc-600">Meta não definida pra este período.</div>
          )}
        </div>
        <div className="col-span-12 space-y-4 sm:col-span-8">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500">Montante · faturamento</div>
              <div className="text-[30px] font-bold leading-none tabular-nums text-zinc-50">{fmtBRLcompact(montante)}</div>
              <div className="mt-1 text-[11px] text-zinc-600">{qtd} operações</div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500">Receita · cash</div>
              <div className="text-[30px] font-bold leading-none tabular-nums text-zinc-200">{fmtBRLcompact(receita)}</div>
              <div className="mt-1 text-[11px] text-zinc-600">{montante > 0 ? `${((receita / montante) * 100).toFixed(0)}% do montante` : ""}</div>
            </div>
          </div>
          {meta != null && (
            <div>
              <div className="h-[7px] overflow-hidden rounded-full" style={{ background: "rgba(255,255,255,.07)" }}>
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, pct ?? 0)}%`, background: color }} />
              </div>
              <div className="mt-1.5 flex justify-between text-[10.5px] tabular-nums text-zinc-500">
                <span>{pct != null ? `${pct.toFixed(1).replace(".", ",")}% da meta` : "—"}</span>
                <span>{gap > 0 ? `faltam ${fmtBRLcompact(gap)}${ritmoNec != null ? ` · ${fmtBRLcompact(ritmoNec)}/dia (${diasRestantes}d)` : ""}` : "✓ meta batida"}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

type AqTab = "visao" | "cro" | "coo" | "receita" | "funil"
function TabBar({ tab, onChange }: { tab: AqTab; onChange: (t: AqTab) => void }) {
  const tabs: Array<[AqTab, string]> = [
    ["visao", "Visão Geral"],
    ["receita", "Receita · Consolidado"],
    ["cro", "CRO · Comercial"],
    ["coo", "COO · Produto"],
    ["funil", "Funil 3D"],
  ]
  return (
    <div className="flex gap-1 border-b border-white/[0.06]">
      {tabs.map(([k, label]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className={`-mb-px border-b-2 px-4 pb-2.5 pt-1 text-[13px] font-semibold transition-colors ${
            tab === k
              ? "border-indigo-400 text-zinc-50"
              : "border-transparent text-zinc-500 hover:text-zinc-300"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function SectionHeader({ id, label, hint }: { id: string; label: string; hint?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-400">
        {label}
      </h2>
      {hint && <span className="text-[10.5px] text-zinc-600">{hint}</span>}
    </div>
  )
}

function AtribuicaoCard({
  a,
}: {
  a: NonNullable<ApiResp["atribuicao_aquisicao"]>
}) {
  const total = a.atribuida.montante + a.nao_atribuida.montante
  const pctAtrib = total > 0 ? (a.atribuida.montante / total) * 100 : 0
  const pctNao = total > 0 ? (a.nao_atribuida.montante / total) * 100 : 0
  const totalQtd = a.atribuida.qtd + a.nao_atribuida.qtd
  const naoAttrAcima10pct = pctNao > 10

  return (
    <div className="rounded-2xl border border-border/60 bg-card/40 p-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Atribuição · Aquisição
          </h3>
          <p className="mt-0.5 text-[10.5px] text-muted-foreground/70">
            Vendas com closer no roster oficial vs fora
          </p>
        </div>
        {naoAttrAcima10pct && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300 ring-1 ring-amber-500/30">
            ⚠ {pctNao.toFixed(0)}% pendente
          </span>
        )}
      </div>

      {/* Stacked bar */}
      <div className="mb-3 flex h-2 overflow-hidden rounded-full bg-zinc-800/40">
        {pctAtrib > 0 && (
          <div style={{ width: `${pctAtrib}%`, background: "#10b981" }} title={`Atribuída ${pctAtrib.toFixed(1)}%`} />
        )}
        {pctNao > 0 && (
          <div style={{ width: `${pctNao}%`, background: "#f59e0b" }} title={`Não atribuída ${pctNao.toFixed(1)}%`} />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 text-[11.5px]">
        <div>
          <div className="flex items-center gap-1.5 text-emerald-400">
            <span className="size-1.5 rounded-sm bg-emerald-500" />
            <span className="font-semibold uppercase tracking-wider">Atribuída</span>
          </div>
          <div className="mt-1 text-[15px] font-bold tabular-nums">
            {fmtBRLcompact(a.atribuida.montante)}
          </div>
          <div className="text-[10.5px] text-muted-foreground/70 tabular-nums">
            {a.atribuida.qtd} vendas · {pctAtrib.toFixed(1)}%
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1.5 text-amber-400">
            <span className="size-1.5 rounded-sm bg-amber-500" />
            <span className="font-semibold uppercase tracking-wider">Não atribuída</span>
          </div>
          <div className="mt-1 text-[15px] font-bold tabular-nums">
            {fmtBRLcompact(a.nao_atribuida.montante)}
          </div>
          <div className="text-[10.5px] text-muted-foreground/70 tabular-nums">
            {a.nao_atribuida.qtd} vendas · {pctNao.toFixed(1)}%
          </div>
        </div>
      </div>

      {totalQtd === 0 && (
        <div className="mt-2 text-[11px] text-muted-foreground/60">
          Sem operações de Aquisição no período.
        </div>
      )}
    </div>
  )
}

function FunilCard({
  f,
}: {
  f: NonNullable<ApiResp["funil_snippet"]>
}) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card/40 p-5">
      <div className="mb-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Funil de Aquisição · CFO
        </h3>
        <p className="mt-0.5 text-[10.5px] text-muted-foreground/70">
          Eficiência do investimento em tráfego · spec §14
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <FunilStat
          label="CAC"
          value={f.cac !== null ? fmtBRLcompact(f.cac) : "—"}
          sub={f.vendas_qtd > 0 ? `${f.vendas_qtd} vendas` : "—"}
        />
        <FunilStat
          label="% Cash Collected"
          value={f.pct_cash_collected !== null ? `${(f.pct_cash_collected * 100).toFixed(0)}%` : "—"}
          sub={f.nova_receita > 0 ? `${fmtBRLcompact(f.cash)} de ${fmtBRLcompact(f.nova_receita)}` : "—"}
        />
        <FunilStat
          label="Tx Lead→MQL"
          value={f.tx_leads_mql !== null ? `${(f.tx_leads_mql * 100).toFixed(1)}%` : "—"}
          sub={`${f.mqls.toLocaleString("pt-BR")} MQLs / ${f.leads.toLocaleString("pt-BR")} leads`}
        />
        <FunilStat
          label="Tx Venda→Ag"
          value={f.tx_venda_ag !== null ? `${(f.tx_venda_ag * 100).toFixed(1)}%` : "—"}
          sub={`${f.vendas_qtd} / ${f.agendamentos.toLocaleString("pt-BR")} ags`}
        />
      </div>

      <div className="mt-3 border-t border-border/40 pt-3 text-[10.5px] text-muted-foreground/70">
        <span className="font-mono">Investimento {fmtBRLcompact(f.spend)}</span>
        <span className="mx-1.5">·</span>
        <span>escopo: aquisição (CS fora do funil)</span>
      </div>
    </div>
  )
}

function FunilStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div>
      <div className="text-[9.5px] font-medium uppercase tracking-[0.15em] text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 text-[15px] font-bold tabular-nums">{value}</div>
      <div className="text-[10px] text-muted-foreground/70">{sub}</div>
    </div>
  )
}


function CategoriaCard({
  label,
  sub,
  tint,
  glow,
  m,
  total,
  onClick,
}: {
  label: string
  sub: string
  tint: string
  glow: string
  m: ProdMetric & { delta_pct?: number | null; montante_anterior?: number }
  total: number
  onClick?: () => void
}) {
  const pct = total > 0 ? (m.montante / total) * 100 : 0
  const empty = m.qtd === 0
  const delta = m.delta_pct
  return (
    <Card
      size="sm"
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault()
          onClick()
        }
      }}
      className={`group relative overflow-hidden rounded-2xl border border-border/80 bg-card transition-all ${glow} ${onClick ? "cursor-pointer hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-primary/40" : ""}`}
    >
      <div
        className="pointer-events-none absolute inset-0 -z-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(420px circle at 30% 0%, rgba(${tint}, 0.14), transparent 70%)`,
        }}
      />
      <div className="relative px-5 py-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <div>
            <h3
              className="text-[13px] font-semibold uppercase tracking-wider"
              style={{ color: `rgb(${tint})` }}
            >
              {label}
            </h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>
          </div>
          <span
            className="font-mono text-[11px] tabular-nums"
            style={{ color: `rgb(${tint})` }}
          >
            {pct.toFixed(1)}%
          </span>
        </div>
        {empty ? (
          <div className="py-2 text-[12px] text-muted-foreground/70">
            Sem operações no período.
          </div>
        ) : (
          <div className="space-y-1.5">
            <MiniStat label="Faturamento" value={fmtBRLcompact(m.montante)} />
            <MiniStat label="Receita" value={fmtBRLcompact(m.receita)} />
            <MiniStat label="Operações" value={String(m.qtd)} />
            <MiniStat label="Ticket médio" value={fmtBRLcompact(m.ticket_medio)} />
            {typeof delta === "number" && (
              <div className="mt-2 border-t border-border/30 pt-2">
                <div
                  className="inline-flex items-center gap-1 text-[10.5px] font-medium tabular-nums"
                  style={{ color: delta >= 0 ? "#10b981" : "#f43f5e" }}
                >
                  {delta >= 0 ? (
                    <TrendingUp className="size-2.5" />
                  ) : (
                    <TrendingDown className="size-2.5" />
                  )}
                  {delta >= 0 ? "+" : ""}
                  {(delta * 100).toFixed(1)}%
                  <span className="text-muted-foreground/60 font-normal">vs período anterior</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-border/40 py-1 last:border-0">
      <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="font-mono text-[13.5px] font-semibold tabular-nums text-foreground">
        {value}
      </span>
    </div>
  )
}

function CacCard({
  label,
  tint,
  cac,
  sub,
}: {
  label: string
  tint: string
  cac: CacItem
  sub: string
}) {
  return (
    <Card
      size="sm"
      className="group relative overflow-hidden rounded-2xl border border-border/80 bg-card transition-all hover:ring-foreground/15"
    >
      <div
        className="pointer-events-none absolute inset-0 -z-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(420px circle at 30% 0%, rgba(${tint}, 0.10), transparent 70%)`,
        }}
      />
      <div className="relative px-5 py-4">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </div>
        <div className="mt-2 text-[28px] font-bold tabular-nums text-foreground">
          {cac.valor !== null && cac.valor > 0 ? fmtBRL(cac.valor) : "—"}
        </div>
        <div className="text-[11.5px] text-muted-foreground">{sub}</div>
      </div>
    </Card>
  )
}
