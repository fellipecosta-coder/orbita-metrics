"use client"

// Hub — landing executivo (redesign CFO), espelhando o protótipo:
// fundo grid+glow → emblema+greeting → faixa de KPIs (count-up + sparkline
// colorida em cada um) → herói Aquisição → grade de departamentos.
// Dados reais: /api/aquisicao_global (periodo=mtd — mês corrente até hoje) +
// /api/hub_summary. Sem número inventado.

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import {
  Users,
  TrendingUp,
  TrendingDown,
  Megaphone,
  Package,
  CalendarDays,
  Wallet,
  ArrowRight,
  Clock,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { apiPyGet } from "@/lib/api-py"
import { Sparkline } from "@/components/aquisicao/sparkline"
import { CalendarBar } from "@/components/ui/calendar-bar"
// Metas por janela ocultadas temporariamente (dados incompletos) — reativar com a linha em hub/page abaixo.
// import { VisaoGlobalBand } from "@/components/hub/visao-global-band"
import type { HubSummary, ComercialSummary, MarketingSummary } from "@/lib/types"

type Pt = { x: string; y: number }
interface Snapshot {
  total: number
  delta_pct: number | null
  novos: number
  ticket: number
  recorrencia_pct: number | null
  roas: number | null
  dNovos: number | null
  dTicket: number | null
  dRoas: number | null
  dRec: number | null
  trend: Pt[]
  trendNovos: Pt[]
  trendTicket: Pt[]
  trendRoas: Pt[]
  trendRec: Pt[]
}
interface DailyPt { dia: string; montante: number; qtd: number; recorrente: number; spend: number }
interface PrevKpis { total: number; novos: number; ticket: number; recorrente: number; spend: number }
interface AquisicaoResp {
  total: number
  delta_pct: number | null
  ticket_medio_nova: number
  by_type: Array<{ qtd: number }>
  natureza?: Record<"Novo" | "Recorrente", { montante: number }>
  daily_trend?: DailyPt[]
  prev_kpis?: PrevKpis
}

function fmtBRLcompact(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}
function hasData<T>(v: T | { error: string } | undefined): v is T {
  return !!v && typeof v === "object" && !("error" in v)
}
// delta period-over-period (fração) — real, vs período anterior.
function pov(cur: number, prev: number): number | null {
  if (!prev || prev === 0) return null
  return (cur - prev) / Math.abs(prev)
}

// Count-up float (preserva decimais; auto-heal em aba oculta).
function useCountUp(target: number, duration = 750): number {
  const [v, setV] = useState(target)
  const ref = useRef(target)
  useEffect(() => {
    if (ref.current === target) return
    const from = 0
    ref.current = target
    let raf = 0
    let start: number | null = null
    const tick = (t: number) => {
      if (start === null) start = t
      const p = Math.min((t - start) / duration, 1)
      setV(from + (target - from) * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const safety = setTimeout(() => setV(target), duration + 160)
    return () => { cancelAnimationFrame(raf); clearTimeout(safety) }
  }, [target, duration])
  return v
}

function DeltaChip({ frac }: { frac: number }) {
  const up = frac >= 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${up ? "text-emerald-400" : "text-rose-400"}`}>
      <Icon className="h-3 w-3" />{up ? "+" : ""}{(frac * 100).toFixed(1).replace(".", ",")}
    </span>
  )
}

interface KpiDef {
  label: string
  target: number | null
  render: (v: number) => string
  spark: Pt[] | null
  sparkColor: string
  delta: number | null
  sub?: string
  color?: string
}
function KpiStat({ k, last }: { k: KpiDef; last: boolean }) {
  const v = useCountUp(k.target ?? 0)
  return (
    <div className={`px-0 lg:px-[22px] ${last ? "" : "lg:border-r lg:border-white/[0.07]"}`}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{k.label}</p>
      <div className="mt-2 flex items-end justify-between gap-2">
        <span className="text-[25px] font-bold leading-none tracking-tight tabular-nums" style={{ color: k.color ?? "#fafafa" }}>
          {k.target == null ? "—" : k.render(v)}
        </span>
        {k.spark && k.spark.length > 1 && (
          <Sparkline data={k.spark} width={60} height={28} stroke={k.sparkColor} fill={`${k.sparkColor}22`} />
        )}
      </div>
      <div className="mt-2 flex h-4 items-center gap-2">
        {k.delta != null && <DeltaChip frac={k.delta} />}
        {k.sub && <span className="text-[10.5px] text-zinc-500">{k.sub}</span>}
      </div>
    </div>
  )
}

export default function HubPage() {
  const [userName, setUserName] = useState<string | null>(null)
  const [greeting, setGreeting] = useState("Bom dia")
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [depts, setDepts] = useState<HubSummary | null>(null)

  useEffect(() => {
    ;(async () => {
      try {
        let j: AquisicaoResp
        try {
          j = await apiPyGet<AquisicaoResp>("/aquisicao-global?periodo=mtd")
        } catch {
          const r = await fetch("/api/aquisicao_global?periodo=mtd")
          if (!r.ok) return
          j = await r.json()
        }
        const dt = j.daily_trend ?? []
        const recorrente = j.natureza?.Recorrente?.montante ?? 0
        const spendTotal = dt.reduce((s, d) => s + (d.spend || 0), 0)
        const novos = (j.by_type ?? []).reduce((s, t) => s + (t.qtd || 0), 0)
        const recPct = j.total > 0 ? (recorrente / j.total) * 100 : null
        const roas = spendTotal > 0 ? j.total / spendTotal : null
        const pk = j.prev_kpis
        const prevRoas = pk && pk.spend > 0 ? pk.total / pk.spend : null
        const prevRecPct = pk && pk.total > 0 ? (pk.recorrente / pk.total) * 100 : null
        setSnap({
          total: j.total,
          delta_pct: j.delta_pct,
          novos,
          ticket: j.ticket_medio_nova,
          recorrencia_pct: recPct,
          roas,
          dNovos: pk ? pov(novos, pk.novos) : null,
          dTicket: pk ? pov(j.ticket_medio_nova, pk.ticket) : null,
          dRoas: roas != null && prevRoas != null ? pov(roas, prevRoas) : null,
          dRec: recPct != null && prevRecPct != null ? pov(recPct, prevRecPct) : null,
          trend: dt.map((d) => ({ x: d.dia, y: d.montante })),
          trendNovos: dt.map((d) => ({ x: d.dia, y: d.qtd })),
          trendTicket: dt.map((d) => ({ x: d.dia, y: d.qtd > 0 ? d.montante / d.qtd : 0 })),
          trendRoas: dt.filter((d) => d.spend > 0).map((d) => ({ x: d.dia, y: d.montante / d.spend })),
          trendRec: dt.map((d) => ({ x: d.dia, y: d.montante > 0 ? (d.recorrente / d.montante) * 100 : 0 })),
        })
      } catch { /* sem fonte → KPIs em "—" */ }
    })()
    ;(async () => {
      try {
        const r = await fetch("/api/hub_summary")
        if (r.ok) setDepts(await r.json())
      } catch { /* cards sem métrica */ }
    })()
    const h = new Date().getHours()
    setGreeting(h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite")
    ;(async () => {
      try {
        const r = await fetch("/api/me")
        if (r.ok) {
          const j = await r.json()
          if (j?.user) { setUserName(j.user.apelido || j.user.nome || j.user.email?.split("@")[0]); return }
        }
      } catch { /* fallback */ }
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (user) setUserName(user.user_metadata?.full_name?.split(" ")[0] || user.email?.split("@")[0] || null)
      } catch { /* dev */ }
    })()
  }, [])

  const comercial = hasData<ComercialSummary>(depts?.comercial) ? (depts!.comercial as ComercialSummary) : null
  const marketing = hasData<MarketingSummary>(depts?.marketing) ? (depts!.marketing as MarketingSummary) : null

  const kpis: KpiDef[] = [
    { label: "Receita consolidada", target: snap?.total ?? null, render: fmtBRLcompact, spark: snap?.trend ?? null, sparkColor: "#a1a1aa", delta: snap?.delta_pct ?? null },
    { label: "Novos clientes", target: snap?.novos ?? null, render: (v) => Math.round(v).toLocaleString("pt-BR"), spark: snap?.trendNovos ?? null, sparkColor: "#71717a", delta: snap?.dNovos ?? null },
    { label: "Ticket médio", target: snap && snap.ticket > 0 ? snap.ticket : null, render: fmtBRLcompact, spark: snap?.trendTicket ?? null, sparkColor: "#71717a", delta: snap?.dTicket ?? null },
    { label: "ROAS", target: snap?.roas ?? null, render: (v) => `${v.toFixed(1).replace(".", ",")}x`, spark: snap?.trendRoas ?? null, sparkColor: "#22c55e", delta: snap?.dRoas ?? null, sub: "blended", color: "#34d399" },
    { label: "Recorrência", target: snap?.recorrencia_pct ?? null, render: (v) => `${Math.round(v)}%`, spark: snap?.trendRec ?? null, sparkColor: "#0ea5e9", delta: snap?.dRec ?? null, sub: "da receita", color: "#38bdf8" },
  ]

  const mktLeadsDelta = marketing?._delta?.total_leads ?? null
  const activeDepts = [
    { href: "/comercial", title: "Comercial", desc: "Vendas, novos clientes e performance da equipe.", icon: Users, rgb: "59, 130, 246",
      metric: comercial ? fmtBRLcompact(comercial.faturamento) : null,
      metricLabel: comercial ? `${comercial.volume_vendas} vendas · faturamento` : "faturamento",
      delta: null as number | null },
    { href: "/marketing", title: "Marketing", desc: "Funil de aquisição, campanhas e origem dos leads.", icon: Megaphone, rgb: "168, 85, 247",
      metric: marketing ? marketing.total_leads.toLocaleString("pt-BR") : null,
      metricLabel: marketing ? `leads · CPL ${fmtBRLcompact(marketing.cpl_medio)}` : "leads · CPL",
      delta: typeof mktLeadsDelta === "number" ? mktLeadsDelta / 100 : null },
  ]
  const plannedDepts = [
    { title: "Produto", desc: "Renovações, ascensões e performance de CS.", icon: Package, rgb: "16, 185, 129" },
    { title: "Eventos", desc: "Ingressos e receita por evento e categoria.", icon: CalendarDays, rgb: "245, 158, 11" },
    { title: "Financeiro", desc: "DRE, fluxo de caixa e margens do grupo.", icon: Wallet, rgb: "161, 161, 170" },
  ]

  return (
    <div className="page-lit min-h-screen">
      <div aria-hidden className="page-glow" />
      <div aria-hidden className="page-grid" />

      <main className="relative z-10 mx-auto max-w-6xl px-6 py-9 sm:px-10">
        {/* Greeting + emblema cromado */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="emblem-halo flex h-[54px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/[0.14]">
              <Image src="/orbita-emblem.svg" alt="Órbita" width={54} height={54} className="h-full w-full object-cover" priority />
            </div>
            <div>
              <h1 className="text-[26px] font-bold tracking-tight text-zinc-50">{greeting}{userName ? `, ${userName}` : ""}.</h1>
              <p className="mt-1 text-[13px] text-zinc-400">Visão geral do Grupo Órbita · receita acumulada do mês corrente até agora.</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> sincronizado
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1.5 text-[12px] font-semibold text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-zinc-500" /> Mês corrente · MTD
            </span>
          </div>
        </div>

        {/* ── Calendário — posição real no mês ── */}
        <CalendarBar className="mt-4" />

        {/* ── Faixa de KPIs executivos ── */}
        <div className="kpi-band mt-4 grid grid-cols-2 gap-y-6 px-5 py-6 sm:grid-cols-3 lg:grid-cols-5">
          {kpis.map((k, i) => <KpiStat key={k.label} k={k} last={i === kpis.length - 1} />)}
        </div>

        {/* ── Metas por janela (visão global multi-janela) ──
             OCULTADO temporariamente: dados de meta por janela (semana/trimestre/ano)
             ainda não estão 100%. Reativar quando completos (descomentar import + linha). */}
        {/* <VisaoGlobalBand className="mt-6" /> */}

        {/* ── FEATURED — Aquisição Global ── */}
        <Link
          href="/aquisicao-global"
          className="glass-hero group relative mt-5 flex items-center justify-between gap-6 overflow-hidden px-6 py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        >
          <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-cyan-400/60 via-indigo-500/40 to-transparent" />
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="mb-0.5 flex items-center gap-2.5">
                <h2 className="text-[17px] font-bold tracking-tight text-zinc-50">Aquisição Global</h2>
                <span className="rounded border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-300">Visão executiva</span>
              </div>
              <p className="truncate text-[12.5px] text-zinc-400">Receita consolidada do Grupo · Vendas Novas, Ascensões e Renovações em uma visão.</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-5">
            {snap && (
              <div className="hidden text-right sm:block">
                <p className="text-[19px] font-bold tabular-nums text-zinc-50">{fmtBRLcompact(snap.total)}</p>
                <p className="text-[10px] text-zinc-500">faturamento · mês corrente</p>
              </div>
            )}
            {snap && snap.trend.length > 1 && (
              <Sparkline data={snap.trend} width={104} height={34} stroke="#22d3ee" fill="rgba(34,211,238,0.14)" ariaLabel="Tendência de receita" />
            )}
            <span className="hidden items-center gap-1.5 rounded-full bg-zinc-50 px-4 py-2 text-[12.5px] font-semibold text-zinc-950 transition-all group-hover:gap-2.5 md:inline-flex">
              Abrir visão <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </Link>

        {/* ── Departamentos ── */}
        <div className="mb-4 mt-9 flex items-baseline justify-between gap-3">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">Departamentos</h2>
          <span className="text-[10.5px] text-zinc-700">{activeDepts.length} ativos · {plannedDepts.length} planejados</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activeDepts.map((d) => (
            <Link
              key={d.title}
              href={d.href}
              className="glass-card group relative flex min-h-[182px] flex-col overflow-hidden p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: `linear-gradient(to right, rgba(${d.rgb}, 0.55), transparent)` }} />
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `rgba(${d.rgb}, 0.1)`, color: `rgb(${d.rgb})` }}>
                  <d.icon className="h-[18px] w-[18px]" />
                </div>
                <h3 className="text-[16px] font-bold tracking-tight text-zinc-50">{d.title}</h3>
              </div>
              <p className="mt-3 flex-1 text-[12.5px] leading-relaxed text-zinc-400">{d.desc}</p>
              <div className="mt-4 flex items-end justify-between border-t border-white/[0.05] pt-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-[18px] font-bold tabular-nums text-zinc-100">{d.metric ?? "—"}</p>
                    {d.delta != null && <DeltaChip frac={d.delta} />}
                  </div>
                  <p className="mt-0.5 text-[10.5px] text-zinc-500">{d.metricLabel}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold transition-all group-hover:gap-2" style={{ color: `rgb(${d.rgb})` }}>
                  Abrir <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          ))}
          {plannedDepts.map((d) => (
            <div key={d.title} className="glass-card relative flex min-h-[182px] flex-col overflow-hidden p-5 opacity-[0.36]">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `rgba(${d.rgb}, 0.08)`, color: `rgb(${d.rgb})` }}>
                  <d.icon className="h-[18px] w-[18px]" />
                </div>
                <h3 className="text-[16px] font-bold tracking-tight text-zinc-400">{d.title}</h3>
              </div>
              <p className="mt-3 flex-1 text-[12.5px] leading-relaxed text-zinc-500">{d.desc}</p>
              <div className="mt-4 flex items-center gap-1.5 border-t border-white/[0.05] pt-3.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-zinc-600">
                <Clock className="h-3 w-3" /> Planejado
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}
