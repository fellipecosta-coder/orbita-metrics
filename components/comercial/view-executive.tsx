"use client"

/**
 * Saude Executiva — v6
 * Monocromatico. Cor apenas como sinal.
 */

import { useState, useEffect } from "react"
import { useCounter } from "@/hooks/use-counter"
import { ComercialDailyChart } from "./comercial-daily-chart"
import { FaturamentoCanonicalCard } from "./faturamento-canonical-card"
import {
  ResponsiveContainer, AreaChart, Area, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from "recharts"
import type { DashboardData } from "@/lib/types"
import { fmt, fmtNum, fmtK } from "@/lib/format"

function SL({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-medium mb-4">{children}</p>
}

function signal(pct: number) {
  if (pct >= 100) return "#22c55e"
  if (pct >= 70) return "#f59e0b"
  return "#ef4444"
}

const TT = { background: "#0a0a0c", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 8, color: "#e4e4e7", fontSize: 11 }

// Próximas ações prioritárias (ref: model-comercial.jsx).
// Só "Renovações vencendo" tem fonte real hoje (Supabase Produto / a-vencer).
// As demais ficam marcadas como pendentes de integração — sem números fabricados.
function PriorityActionsPanel() {
  const [renov, setRenov] = useState<number | null>(null)

  useEffect(() => {
    fetch("/api/produto/a-vencer")
      .then(r => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
      .then(d => { if (d && typeof d.total_30d === "number") setRenov(d.total_30d) })
      .catch(() => {})
  }, [])

  const items: Array<{ label: string; val: string; color: string; pending?: boolean }> = [
    { label: "Propostas sem resposta +48h", val: "—", color: "#52525b", pending: true },
    { label: "Reuniões pendentes hoje", val: "—", color: "#52525b", pending: true },
    { label: "Leads MQL sem contato", val: "—", color: "#52525b", pending: true },
    {
      label: "Renovações vencendo em 30d",
      val: renov !== null ? `${renov} contrato${renov === 1 ? "" : "s"}` : "…",
      color: renov && renov > 0 ? "#f59e0b" : "#71717a",
    },
  ]

  return (
    <div className="card-refined p-5">
      <SL>Próximas ações prioritárias</SL>
      {items.map((a) => (
        <div key={a.label} className="flex items-baseline justify-between border-b border-zinc-800/40 py-2 last:border-0">
          <span className="text-[12px] text-zinc-400">
            {a.label}
            {a.pending && <span className="ml-1.5 text-[9px] uppercase tracking-wide text-zinc-600">aguardando integração</span>}
          </span>
          <span className="ml-3 whitespace-nowrap font-mono text-[12.5px] font-bold tabular-nums" style={{ color: a.color }}>
            {a.val}
          </span>
        </div>
      ))}
    </div>
  )
}

export function ViewExecutive({ data, year, month }: { data: DashboardData; year: number; month: number }) {
  const { kpis, kpi_delta, metas, daily_trend } = data
  const cac = (data as any).cac || { available: false }

  // Cal.com reunioes — use selected year/month, not hardcoded now
  const [calData, setCalData] = useState<any>(null)
  useEffect(() => {
    fetch(`/api/reunioes_data?year=${year}&month=${month}`)
      .then(r => { if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); return r.json() })
      .then(d => { if (d.available !== false) setCalData(d) })
      .catch(() => {})
  }, [year, month])

  // Use API-computed values instead of client-side recalculation
  // This ensures correctness across timezones and for any selected month
  const diasRestantes = data.meta_diaria?.dias_restantes ?? 0
  const diasElapsed = (data as any).elapsed_days ?? 0
  const restante = Math.max(metas.faturamento - kpis.faturamento, 0)
  const metaDiariaFat = diasRestantes > 0 ? restante / diasRestantes : 0

  // Business days total = elapsed + remaining
  const diasTotal = diasElapsed + diasRestantes
  const pctMesDecorrido = diasTotal > 0 ? Math.round((diasElapsed / diasTotal) * 100) : 0
  const ritmo = Math.round(metas.pct_faturamento - pctMesDecorrido)
  const ritmoColor = ritmo >= 0 ? "#22c55e" : ritmo >= -10 ? "#f59e0b" : "#ef4444"

  const avgDiario = diasElapsed > 0 ? kpis.faturamento / diasElapsed : 0
  const projecao = diasTotal > 0 ? Math.round(avgDiario * diasTotal) : 0
  const gapProjetado = metas.faturamento - projecao

  const inadimplencia = kpis.faturamento - kpis.cash_collected
  const pctInadimplencia = kpis.faturamento > 0 ? Math.round((inadimplencia / kpis.faturamento) * 100) : 0

  const metaVendas = (metas as any).vendas ?? metas.fechamentos ?? 100
  const vendasRestantes = Math.max(metaVendas - kpis.volume_vendas, 0)
  const agendRestantes = Math.max(metas.agendamentos - kpis.total_agendamentos, 0)
  const vendasDia = diasRestantes > 0 ? Math.ceil(vendasRestantes / diasRestantes) : 0
  const agendDia = diasRestantes > 0 ? Math.ceil(agendRestantes / diasRestantes) : 0

  const metaTicket = (metas as any).ticket_medio_meta ?? 26000
  const vendas_gap = metaVendas > 0 ? Math.max(1 - kpis.volume_vendas / metaVendas, 0) : 0
  const ticket_gap = metaTicket > 0 ? Math.max(1 - kpis.ticket_medio / metaTicket, 0) : 0
  const total_gap_weight = vendas_gap + ticket_gap + 0.001
  const gapData = [
    { name: "Volume", value: Math.round((vendas_gap / total_gap_weight) * 100), fill: "#a1a1aa", detail: `${kpis.volume_vendas}/${metaVendas} vendas` },
    { name: "Ticket", value: Math.round((ticket_gap / total_gap_weight) * 100), fill: "#71717a", detail: `${fmt(kpis.ticket_medio)} vs ${fmt(metaTicket)}` },
    { name: "Outros", value: Math.max(100 - Math.round((vendas_gap / total_gap_weight) * 100) - Math.round((ticket_gap / total_gap_weight) * 100), 0), fill: "#3f3f46", detail: "Conversao, pipeline" },
  ].filter(g => g.value > 0)

  const alerts: string[] = []
  if (ritmo < -10) alerts.push(`Ritmo ${ritmo} p.p. abaixo — meta em risco`)
  if (pctInadimplencia > 50) alerts.push(`${pctInadimplencia}% nao recebido — risco inadimplencia`)
  if (gapProjetado > 0) alerts.push(`Projecao ${fmt(gapProjetado)} abaixo da meta`)

  const prodData = (data.product_mix || []).map((p: any) => ({ name: p.produto, value: p.faturamento }))
  const PROD_COLORS = ["#e4e4e7", "#a1a1aa", "#71717a", "#52525b", "#3f3f46"]

  const fatAnimated = useCounter(kpis.faturamento)

  return (
    <div className="space-y-6 view-enter">

      {/* Alertas — discretos */}
      {alerts.length > 0 && (
        <div className="border-l-2 border-signal-danger/40 pl-4 space-y-0.5">
          {alerts.map((a, i) => (
            <p key={i} className="text-[11px] text-zinc-400">{a}</p>
          ))}
        </div>
      )}

      {/* Gráfico diário — fonte: nossa supabase (mesma de /aquisicao-global) */}
      <ComercialDailyChart periodo="mtd" />

      {/* 4 KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-refined p-5">
          <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-600 mb-1">Faturamento</p>
          <p className="text-2xl font-bold font-heading tabular-nums tracking-tight">{fmt(fatAnimated)}</p>
          <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden mt-3 mb-1.5">
            <div className="h-full rounded-full" style={{ width: `${Math.min(metas.pct_faturamento, 100)}%`, background: signal(metas.pct_faturamento) }} />
          </div>
          <div className="flex justify-between text-[9px] tabular-nums text-zinc-500">
            <span>{metas.pct_faturamento}% meta</span>
            <span style={{ color: ritmoColor }}>{ritmo >= 0 ? "+" : ""}{ritmo} p.p.</span>
          </div>
        </div>

        <div className="card-refined p-5">
          <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-600 mb-1">Cash Collected</p>
          <p className="text-2xl font-bold font-heading tabular-nums tracking-tight">{fmt(kpis.cash_collected)}</p>
          <p className="text-[10px] text-zinc-600 mt-2">{kpis.pct_recebido}% do faturado</p>
          <p className="text-[10px] tabular-nums mt-0.5" style={{ color: pctInadimplencia > 40 ? "#ef4444" : "#71717a" }}>
            {fmt(inadimplencia)} em aberto
          </p>
        </div>

        <div className="card-refined p-5">
          <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-600 mb-1">Projecao</p>
          <p className="text-2xl font-bold font-heading tabular-nums tracking-tight">{fmt(projecao)}</p>
          <p className="text-[10px] tabular-nums mt-2" style={{ color: gapProjetado > 0 ? "#ef4444" : "#22c55e" }}>
            {gapProjetado > 0 ? `${fmt(gapProjetado)} abaixo` : `${fmt(Math.abs(gapProjetado))} acima`}
          </p>
          <p className="text-[10px] text-zinc-600">{diasRestantes} dias uteis restantes</p>
        </div>

        <div className="card-refined p-5">
          <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-600 mb-1">Necessario / Dia</p>
          <div className="space-y-2 mt-2">
            <div className="flex justify-between items-baseline">
              <span className="text-[10px] text-zinc-600">Vendas</span>
              <span className="text-xl font-bold font-heading tabular-nums">{vendasDia}</span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-[10px] text-zinc-600">Agend.</span>
              <span className="text-xl font-bold font-heading tabular-nums">{agendDia}</span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-[10px] text-zinc-600">Fat.</span>
              <span className="text-sm font-bold font-heading tabular-nums">{fmtK(Math.round(metaDiariaFat))}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Próximas ações prioritárias */}
      <PriorityActionsPanel />

      {/* Gap + Decomposicao */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="card-refined p-5 md:col-span-2">
          <div className="flex justify-between items-center mb-4">
            <SL>Faturado vs Recebido</SL>
            <span className="text-[10px] tabular-nums text-zinc-500">{fmt(inadimplencia)} em aberto</span>
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={(() => {
              let cF = 0, cC = 0
              return daily_trend.map(d => { cF += d.faturamento; cC += d.cash; return { date: d.date, faturado: Math.round(cF), recebido: Math.round(cC) } })
            })()} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
              <defs>
                <linearGradient id="gFat" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#a1a1aa" stopOpacity={0.12} />
                  <stop offset="95%" stopColor="#a1a1aa" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gCash" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#fafafa" stopOpacity={0.06} />
                  <stop offset="95%" stopColor="#fafafa" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" />
              <XAxis dataKey="date" tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fill: "#52525b", fontSize: 9 }} tickFormatter={fmtK} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={TT} formatter={(v: any, n: any) => [fmt(Number(v)), n === "faturado" ? "Faturado" : "Recebido"]} />
              <Area type="monotone" dataKey="faturado" stroke="#71717a" strokeWidth={1.5} fill="url(#gFat)" dot={false} activeDot={{ r: 3, fill: "#a1a1aa" }} />
              <Area type="monotone" dataKey="recebido" stroke="#e4e4e7" strokeWidth={2} fill="url(#gCash)" dot={false} activeDot={{ r: 3, fill: "#fafafa" }} />
            </AreaChart>
          </ResponsiveContainer>
          <div className="flex justify-center gap-6 mt-3">
            <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-500 rounded" /> Faturado</span>
            <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-300 rounded" /> Recebido</span>
          </div>
        </div>

        {restante > 0 && (
          <div className="card-refined p-5">
            <SL>Decomposicao do Gap</SL>
            <ResponsiveContainer width="100%" height={140}>
              <PieChart>
                <Pie data={gapData} dataKey="value" cx="50%" cy="50%" innerRadius={38} outerRadius={55} paddingAngle={3} strokeWidth={0}>
                  {gapData.map((g, i) => <Cell key={i} fill={g.fill} />)}
                </Pie>
                <Tooltip contentStyle={TT} formatter={(v: any, _: any, e: any) => [`${v}%`, e.payload.detail]} />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-1 mt-2">
              {gapData.map(g => (
                <div key={g.name} className="flex items-center justify-between text-[10px]">
                  <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-sm" style={{ background: g.fill }} />{g.name}</span>
                  <span className="text-zinc-500 tabular-nums">{g.value}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Categorias canônicas (Aquisição/Renovação/Ascensão + Novo×Recorrente).
          Hoje só renderiza pro mês corrente — endpoint /api/v2/faturamento
          ainda usa PeriodKey relativo. Adicionar suporte a year/month
          arbitrário fica como follow-up. */}
      {(() => {
        const now = new Date()
        const isCurrentMonth =
          year === now.getFullYear() && month === now.getMonth() + 1
        return (
          <FaturamentoCanonicalCard periodo="mtd" enabled={isCurrentMonth} />
        )
      })()}

      {/* Produtos + Vendedores */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="card-refined p-5">
          <SL>Mix de Produtos</SL>
          <div className="flex gap-6">
            <ResponsiveContainer width={120} height={120}>
              <PieChart>
                <Pie data={prodData} dataKey="value" cx="50%" cy="50%" innerRadius={30} outerRadius={50} paddingAngle={2} strokeWidth={0}>
                  {prodData.map((_: any, i: number) => <Cell key={i} fill={PROD_COLORS[i] || "#3f3f46"} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="flex-1 space-y-3">
              {(data.product_mix || []).map((p: any, i: number) => (
                <div key={p.produto}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] flex items-center gap-2">
                      <span className="w-2 h-2 rounded-sm" style={{ background: PROD_COLORS[i] }} />{p.produto}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums">{fmt(p.faturamento)}</span>
                  </div>
                  <p className="text-[9px] text-zinc-600 tabular-nums ml-4">{p.vendas}v · {p.pct_faturamento}%</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card-refined p-5">
          <SL>Ranking de Vendedores</SL>
          <div className="space-y-3">
            {data.closers.map((c: any, i: number) => {
              const pct = c.meta_fat > 0 ? Math.round((c.faturamento / c.meta_fat) * 100) : 0
              const ticket = c.vendas > 0 ? Math.round(c.faturamento / c.vendas) : 0
              return (
                <div key={c.name}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-medium">{c.name}</span>
                    <div className="flex items-center gap-3 text-[10px] tabular-nums">
                      <span className="text-zinc-500">{c.vendas}v · {fmt(ticket)}</span>
                      <span className="font-semibold" style={{ color: signal(pct) }}>{pct}%</span>
                    </div>
                  </div>
                  <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%`, background: "#a1a1aa" }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Reunioes + Conversoes */}
      {calData?.by_closer?.length > 0 && (() => {
        const totalAgend = calData.totals?.bookings || 0
        const totalShow = calData.totals?.realizados || 0
        const totalNoShow = calData.totals?.no_show || 0
        const taxaShow = calData.totals?.taxa_show || 0
        const taxaFech = kpis.total_agendamentos > 0 ? Math.round((kpis.volume_vendas / kpis.total_agendamentos) * 100) : 0

        return (
          <div className="card-refined p-5">
            <div className="flex items-center justify-between mb-4">
              <SL>Reunioes & Conversoes — Closers</SL>
              <div className="flex gap-5 text-[10px] tabular-nums text-zinc-500">
                <span>{totalAgend} agendadas</span>
                <span>{totalShow} realizadas</span>
                <span style={{ color: taxaShow >= 75 ? "#22c55e" : taxaShow >= 60 ? "#f59e0b" : "#ef4444" }}>{taxaShow}% show rate</span>
                <span>{taxaFech}% fech.</span>
              </div>
            </div>

            <div className="space-y-2">
              {calData.by_closer.map((c: any) => {
                const closer = data.closers.find((cl: any) => cl.name === c.name)
                const vendas = closer?.vendas || 0
                const convAgendVenda = c.realizados > 0 ? Math.round((vendas / c.realizados) * 100) : 0
                const showColor = c.taxa_show >= 80 ? "#22c55e" : c.taxa_show >= 60 ? "#f59e0b" : "#ef4444"

                return (
                  <div key={c.name} className="flex items-center gap-4 py-2 border-b border-zinc-800/30 last:border-0">
                    <span className="text-[11px] font-medium w-32 truncate">{c.name}</span>
                    <div className="flex-1 grid grid-cols-5 gap-2 text-center">
                      <div>
                        <p className="text-[11px] font-semibold tabular-nums">{c.agendados}</p>
                        <p className="text-[8px] text-zinc-600">Agend.</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold tabular-nums">{c.realizados}</p>
                        <p className="text-[8px] text-zinc-600">Realiz.</p>
                      </div>
                      <div>
                        <p className="text-[11px] tabular-nums text-zinc-500">{c.no_show}</p>
                        <p className="text-[8px] text-zinc-600">No-Show</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold tabular-nums" style={{ color: showColor }}>{c.taxa_show}%</p>
                        <p className="text-[8px] text-zinc-600">Show</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold tabular-nums">{vendas}v <span className="text-zinc-500 font-normal">({convAgendVenda}%)</span></p>
                        <p className="text-[8px] text-zinc-600">Fechou</p>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* CAC */}
      {cac.available && (() => {
        const roi = kpis.faturamento > 0 && cac.total_spend > 0 ? (kpis.faturamento / cac.total_spend) : 0
        return (
          <div className="card-refined p-5">
            <SL>Custo de Aquisicao</SL>
            <div className="grid grid-cols-5 gap-6">
              {[
                { label: "Investido", value: fmt(cac.total_spend) },
                { label: "CAC", value: fmt(cac.cac) },
                { label: "CPL", value: fmt(cac.cpl) },
                { label: "Payback", value: `${cac.payback_ratio}x` },
                { label: "ROI", value: `${roi.toFixed(1)}x`, highlight: true },
              ].map(m => (
                <div key={m.label} className="text-center">
                  <p className="text-[9px] uppercase tracking-wider text-zinc-600 mb-1">{m.label}</p>
                  <p className={`font-bold font-heading tabular-nums ${m.highlight ? "text-lg" : "text-sm"}`}>{m.value}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-3 border-t border-zinc-800/40">
              <div className="flex items-center justify-between text-[10px] text-zinc-500">
                <span>Cada R$ 1 investido gera R$ {roi.toFixed(1)} em faturamento</span>
                <span>Margem: {kpis.ticket_medio > 0 ? Math.round((1 - cac.cac / kpis.ticket_medio) * 100) : 0}%</span>
              </div>
              <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden mt-2">
                <div className="h-full rounded-full bg-zinc-400" style={{ width: `${Math.min(roi * 10, 100)}%` }} />
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
