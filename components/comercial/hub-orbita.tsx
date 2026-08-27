"use client"

// HubOrbita — Cockpit Comercial espelhando o protótipo CFO.
// Estrutura: CockpitStrip → 4 KPI cards (signal bar) → pace chart (8col) + ações (4col).
// Dados 100% reais do DashboardData; "em breve" honesto onde Zoho está em stub.

import { useEffect, useState } from "react"
import { AlertTriangle, ChevronRight } from "lucide-react"
import { useCounter } from "@/hooks/use-counter"
import type { DashboardData } from "@/lib/types"
import { fmt, fmtK } from "@/lib/format"
import { Sparkline } from "@/components/aquisicao/sparkline"

type View = "funil" | "equipe" | "reunioes"

interface ReunioesData {
  available?: boolean
  totals?: { bookings?: number; realizados?: number; no_show?: number; taxa_show?: number }
  by_closer?: { name: string; agendados: number; realizados: number; no_show: number; taxa_show: number }[]
}

function signal(pct: number) {
  if (pct >= 100) return "#22c55e"
  if (pct >= 70) return "#f59e0b"
  return "#ef4444"
}

function SL({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
      {children}
    </p>
  )
}

function AnimatedCurrency({ value }: { value: number }) {
  const v = useCounter(value)
  return <span className="tabular-nums">{fmt(v)}</span>
}

function AnimatedNumber({ value, suffix }: { value: number; suffix?: string }) {
  const v = useCounter(value)
  return <span className="tabular-nums">{v}{suffix}</span>
}

interface Props {
  data: DashboardData
  onNavigate: (view: View) => void
  year: number
  month: number
}

export function HubOrbita({ data, onNavigate, year, month }: Props) {
  const { kpis, metas, funnel, funnel_conversions } = data

  const diasRestantes = data.meta_diaria?.dias_restantes ?? 0
  const diasElapsed = (data as DashboardData & { elapsed_days?: number }).elapsed_days ?? 0
  const diasTotal = diasElapsed + diasRestantes
  const pctMesDecorrido = diasTotal > 0 ? Math.round((diasElapsed / diasTotal) * 100) : 0
  const ritmo = Math.round(metas.pct_faturamento - pctMesDecorrido)
  const ritmoColor = ritmo >= 0 ? "#22c55e" : ritmo >= -10 ? "#f59e0b" : "#ef4444"

  const restante = Math.max(metas.faturamento - kpis.faturamento, 0)
  const runRateDia = diasRestantes > 0 ? restante / diasRestantes : 0
  const metaVendas = (metas as typeof metas & { vendas?: number }).vendas ?? metas.fechamentos ?? 0
  const convGeral = kpis.total_agendamentos > 0
    ? Number(((kpis.volume_vendas / kpis.total_agendamentos) * 100).toFixed(1))
    : 0

  // Prioridades (reais, sem Zoho)
  const priorities: { tone: "danger" | "warning"; text: string }[] = []
  if (ritmo < -10) priorities.push({ tone: "danger", text: `Ritmo ${ritmo} p.p. abaixo — precisa acelerar` })
  if (diasRestantes > 0) {
    const vDia = Math.ceil(Math.max(metaVendas - kpis.volume_vendas, 0) / diasRestantes)
    if (vDia > 0) priorities.push({ tone: "warning", text: `${vDia} vendas/dia nos ${diasRestantes} dias úteis restantes` })
  }

  // Reuniões (Cal.com)
  const [cal, setCal] = useState<ReunioesData | null>(null)
  useEffect(() => {
    fetch(`/api/reunioes_data?year=${year}&month=${month}`)
      .then(r => { if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); return r.json() })
      .then(d => { if (d?.available !== false) setCal(d) })
      .catch(() => {})
  }, [year, month])

  const taxaShow = cal?.totals?.taxa_show ?? null
  const topCloser = (data.closers ?? []).sort((a, b) => b.faturamento - a.faturamento)[0]

  // Série diária para sparkline do pace (acumulado das vendas)
  const dailySeries = (data.daily_trend ?? []).map((d) => ({
    x: d.date,
    y: d.faturamento,
  }))

  const fatSignal = signal(metas.pct_faturamento)
  const vendasSignal = signal(metaVendas > 0 ? (kpis.volume_vendas / metaVendas) * 100 : 0)

  return (
    <div className="space-y-4">

      {/* ── CockpitStrip — 5 KPIs horizontais ── */}
      <div
        className="flex flex-wrap items-center rounded-2xl border border-white/[0.07] px-5 py-4"
        style={{ background: "rgba(255,255,255,.022)" }}
      >
        {[
          {
            l: "Meta MTD",
            v: <span style={{ color: fatSignal }}><AnimatedCurrency value={kpis.faturamento} /></span>,
            s: `${metas.pct_faturamento}% de ${fmtK(metas.faturamento)}`,
          },
          {
            l: "Run-rate",
            v: fmtK(Math.round(runRateDia)),
            s: `por dia útil · ${diasRestantes} restantes`,
          },
          {
            l: "Pace",
            v: <span style={{ color: ritmoColor }}>{ritmo >= 0 ? "No ritmo" : "Abaixo"}</span>,
            s: `${ritmo >= 0 ? "+" : ""}${ritmo} p.p. vs esperado`,
          },
          {
            l: "Ticket médio",
            v: fmtK(kpis.faturamento > 0 && kpis.volume_vendas > 0 ? Math.round(kpis.faturamento / kpis.volume_vendas) : 0),
            s: "novos clientes",
          },
          {
            l: "Top closer",
            v: topCloser?.name ?? "—",
            s: topCloser ? `${topCloser.vendas} vendas no período` : "sem dados",
          },
        ].map((it, i, arr) => (
          <div key={it.l} className="flex items-stretch" {...(i === 0 ? { "data-testid": "kpi-faturamento" } : {})}>
            {i > 0 && <div className="mx-5 w-px self-stretch bg-white/[0.07]" />}
            <div className="leading-snug">
              <SL>{it.l}</SL>
              <div
                className="mt-1 text-[16px] font-bold tabular-nums text-zinc-100"
                {...(i === 0 ? { "data-testid": "kpi-faturamento-value" } : {})}
              >{it.v}</div>
              <div className="mt-0.5 text-[10.5px] text-zinc-500">{it.s}</div>
            </div>
          </div>
        ))}
      </div>

      {/* ── Prioridades do dia (se houver) ── */}
      {priorities.length > 0 && (
        <div
          className="flex flex-wrap items-start gap-3 rounded-2xl border border-white/[0.07] p-4"
          style={{ background: "rgba(255,255,255,.018)" }}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <SL>Prioridades do dia</SL>
          {priorities.map((p, i) => (
            <div key={i} className="flex items-start gap-2 w-full">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: p.tone === "danger" ? "#ef4444" : "#f59e0b" }}
              />
              <p className="text-[12px] leading-snug text-zinc-300">{p.text}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── 4 KPI cards full-width ── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: "Faturamento novos", value: <AnimatedCurrency value={kpis.faturamento} />, delta: null, sub: `meta ${fmtK(metas.faturamento)}`, signalPct: metas.pct_faturamento },
          { label: "Vendas novas", value: <AnimatedNumber value={kpis.volume_vendas} />, delta: null, sub: metaVendas > 0 ? `meta ${metaVendas}` : "no mês", signalPct: metaVendas > 0 ? (kpis.volume_vendas / metaVendas) * 100 : null },
          { label: "Ticket médio", value: fmtK(kpis.faturamento > 0 && kpis.volume_vendas > 0 ? Math.round(kpis.faturamento / kpis.volume_vendas) : 0), delta: null, sub: "novos clientes", signalPct: null },
          { label: "Conversão agend.→venda", value: `${convGeral}%`, delta: null, sub: `${kpis.total_agendamentos} agendamentos`, signalPct: null },
        ].map((k) => (
          <div
            key={k.label}
            className="rounded-2xl border border-white/[0.07] p-[18px]"
            style={{ background: "rgba(255,255,255,.022)" }}
          >
            <SL>{k.label}</SL>
            <div className="mt-2.5 text-[28px] font-extrabold leading-none tracking-tight tabular-nums text-zinc-50">
              {k.value}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-[11px] text-zinc-500">{k.sub}</span>
            </div>
            {k.signalPct != null && (
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.min(k.signalPct, 100)}%`, background: signal(k.signalPct) }}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* ── Pace chart (8col) + Ações prioritárias (4col) ── */}
      <div className="grid grid-cols-12 gap-4">
        {/* Pace chart — sparkline acumulada */}
        <div
          className="col-span-12 rounded-2xl border border-white/[0.07] p-5 lg:col-span-8"
          style={{ background: "rgba(255,255,255,.022)" }}
        >
          <SL>Pace diário · faturado acumulado vs meta</SL>
          <p className="mt-1 text-[11px] text-zinc-600">Série diária do período. Clique em Funil para drill completo.</p>
          {dailySeries.length > 1 ? (
            <div className="mt-4">
              <Sparkline
                data={dailySeries}
                width={700}
                height={200}
                stroke="#a1a1aa"
                fill="rgba(161,161,170,0.1)"
                ariaLabel="Pace faturamento"
              />
            </div>
          ) : (
            <div className="mt-8 flex items-center justify-center rounded-xl border border-white/[0.05] py-8 text-[12px] text-zinc-600">
              Série diária ainda não disponível para este período.
            </div>
          )}
          {/* Legenda */}
          <div className="mt-3 flex gap-5">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="inline-block h-0.5 w-3.5 bg-zinc-400" /> Realizado
            </span>
          </div>
        </div>

        {/* Ações prioritárias */}
        <div
          className="col-span-12 rounded-2xl border border-white/[0.07] p-5 lg:col-span-4"
          style={{ background: "rgba(255,255,255,.022)" }}
        >
          <SL>Próximas ações prioritárias</SL>
          <div className="mt-3 space-y-0">
            {[
              {
                label: "Reuniões pendentes hoje",
                val: `${kpis.total_agendamentos > 0 ? kpis.total_agendamentos : "—"} reuniões`,
                color: "#fafafa",
                onClick: () => onNavigate("reunioes"),
              },
              {
                label: "Show rate",
                val: taxaShow != null ? `${taxaShow}%` : "—",
                color: taxaShow != null ? signal(taxaShow >= 75 ? 100 : taxaShow >= 60 ? 80 : 0) : "#71717a",
                onClick: () => onNavigate("reunioes"),
              },
              {
                label: "Leads MQL sem contato",
                val: `${kpis.total_mql ?? "—"} MQLs`,
                color: "#fafafa",
                onClick: () => onNavigate("funil"),
              },
              {
                label: "Funil de conversão",
                val: `${convGeral}% conv.`,
                color: convGeral > 0 ? signal(convGeral >= 5 ? 100 : convGeral >= 3 ? 70 : 0) : "#71717a",
                onClick: () => onNavigate("funil"),
              },
            ].map((a) => (
              <button
                key={a.label}
                onClick={a.onClick}
                className="flex w-full items-baseline justify-between border-b border-white/[0.07] py-2.5 text-left last:border-0 hover:bg-white/[0.02]"
              >
                <span className="text-[12px] text-zinc-400">{a.label}</span>
                <span className="ml-3 flex items-center gap-1 font-mono text-[12.5px] font-bold" style={{ color: a.color, whiteSpace: "nowrap" }}>
                  {a.val}
                  <ChevronRight className="h-3 w-3 text-zinc-600" />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Time — ranking rápido → drill Equipe ── */}
      {(data.closers ?? []).length > 0 && (
        <div
          className="rounded-2xl border border-white/[0.07] p-5"
          style={{ background: "rgba(255,255,255,.022)" }}
        >
          <div className="mb-3 flex items-center justify-between">
            <SL>Time — performance</SL>
            <button
              onClick={() => onNavigate("equipe")}
              className="text-[11px] font-semibold text-indigo-400 transition-colors hover:text-indigo-300"
            >
              Ver equipe →
            </button>
          </div>
          <div className="space-y-2">
            {(data.closers ?? []).slice(0, 5).map((c, i) => {
              const ticket = c.vendas > 0 ? Math.round(c.faturamento / c.vendas) : 0
              const maxFat = Math.max(...(data.closers ?? []).map((x) => x.faturamento), 1)
              return (
                <div key={c.name}>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-[11px] font-medium text-zinc-200">
                      <span className="w-3 text-[9px] tabular-nums text-zinc-600">{i + 1}</span>
                      {c.name}
                    </span>
                    <span className="text-[10px] tabular-nums text-zinc-400">{c.vendas}v · {fmt(ticket)}</span>
                  </div>
                  <div className="ml-4 mt-1 h-[3px] overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full rounded-full bg-zinc-400" style={{ width: `${(c.faturamento / maxFat) * 100}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
