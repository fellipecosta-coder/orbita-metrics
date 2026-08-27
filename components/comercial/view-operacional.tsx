"use client"

/**
 * Operacional — v6
 * Monocromatico. Cor apenas como sinal.
 */

import { useCounter } from "@/hooks/use-counter"
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine,
} from "recharts"
import type { DashboardData } from "@/lib/types"
import { fmt, fmtNum, fmtK } from "@/lib/format"

function SL({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-medium mb-4">{children}</p>
}

function signal(pct: number): string {
  if (pct >= 100) return "#22c55e"
  if (pct >= 70) return "#f59e0b"
  return "#ef4444"
}

const TT = { background: "#0a0a0c", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 8, color: "#e4e4e7", fontSize: 11 }

const SCORING_COLORS: Record<string, string> = {
  "Muito Qualificado": "#e4e4e7", "Qualificado": "#a1a1aa",
  "Neutro": "#71717a", "Semi Desqualificado": "#52525b",
}

export function ViewOperacional({ data }: { data: DashboardData }) {
  const { kpis, metas, daily_trend, funnel, funnel_conversions, lead_scoring } = data
  const negTime = data.negotiation_time
  const metaDiaria = data.meta_diaria || {} as any
  const lossReasons = (data as any).loss_reasons || { available: false }
  const attendance = (data as any).attendance || { available: false }
  const isOpen = (metaDiaria.dias_restantes || 0) > 0

  let cumFat = 0
  const dailyTarget = metas.faturamento / (daily_trend.length || 1)
  let idealCum = 0
  const cumData = daily_trend.map(d => {
    cumFat += d.faturamento; idealCum += dailyTarget
    return { date: d.date, realizado: Math.round(cumFat), ideal: Math.round(idealCum) }
  })

  return (
    <div className="space-y-6 view-enter">

      {/* METAS */}
      <div className="card-refined p-5">
        <SL>{isOpen ? "Progresso vs Meta" : "Resultado Final"}</SL>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
          {[
            { label: "Leads", atual: kpis.total_leads, meta: metas.leads, pct: metas.pct_leads },
            { label: "MQLs", atual: kpis.total_mql, meta: metas.mqls, pct: metas.pct_mqls },
            { label: "Agendamentos", atual: kpis.total_agendamentos, meta: metas.agendamentos, pct: metas.pct_agendamentos },
            { label: "Faturamento", atual: kpis.faturamento, meta: metas.faturamento, pct: metas.pct_faturamento, isCurrency: true },
          ].map(m => (
            <div key={m.label}>
              <div className="flex justify-between items-baseline mb-2">
                <span className="text-[10px] text-zinc-500">{m.label}</span>
                <span className="text-[10px] font-semibold tabular-nums" style={{ color: signal(m.pct) }}>{m.pct}%</span>
              </div>
              <p className="text-lg font-bold font-heading tabular-nums mb-2">
                {m.isCurrency ? fmtK(m.atual) : fmtNum(m.atual)}
              </p>
              <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden mb-1">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(m.pct, 100)}%`, background: signal(m.pct) }} />
              </div>
              <p className="text-[9px] text-zinc-600 tabular-nums">
                meta: {m.isCurrency ? fmtK(m.meta) : fmtNum(m.meta)}
              </p>
            </div>
          ))}
        </div>
        {isOpen && metaDiaria.dias_restantes > 0 && (
          <div className="mt-4 pt-3 border-t border-zinc-800/40 flex flex-wrap gap-6 text-[10px] text-zinc-500">
            <span>{metaDiaria.dias_restantes} dias restantes</span>
            <span className="tabular-nums">Vendas/dia: <span className="text-zinc-300 font-semibold">{Math.ceil(metaDiaria.fechamentos || 0)}</span></span>
            <span className="tabular-nums">Agend/dia: <span className="text-zinc-300 font-semibold">{Math.ceil(metaDiaria.agendamentos || 0)}</span></span>
            <span className="tabular-nums">Fat/dia: <span className="text-zinc-300 font-semibold">{fmtK(Math.round(metaDiaria.faturamento || 0))}</span></span>
          </div>
        )}
      </div>

      {/* FUNIL + TEMPO */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="card-refined p-5">
          <SL>Funil de Vendas</SL>
          <div className="space-y-1">
            {(funnel || []).map((step: any, i: number) => {
              const max = (funnel || [])[0]?.value || 1
              const width = Math.max((step.value / max) * 100, 6)
              const conv = (funnel_conversions || [])[i - 1]
              return (
                <div key={step.name}>
                  {conv && (
                    <p className="text-center py-0.5 text-[9px] text-zinc-600 tabular-nums">{conv.rate}% ↓</p>
                  )}
                  <div className="flex items-center gap-3">
                    <span className="w-24 text-[10px] text-zinc-400">{step.name}</span>
                    <div className="flex-1 h-7 rounded bg-zinc-800/30">
                      <div className="h-full rounded flex items-center px-3 transition-all duration-700"
                        style={{ width: `${width}%`, background: "rgba(255,255,255,0.05)" }}>
                        <span className="text-[11px] font-semibold tabular-nums">{fmtNum(step.value)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="card-refined p-5">
          <SL>Tempo de Fechamento</SL>
          <div className="flex gap-4 mb-5">
            <div className="flex-1 text-center">
              <p className="text-3xl font-bold font-heading tabular-nums">{negTime.media_dias}</p>
              <p className="text-[9px] text-zinc-600 mt-1">Media (dias)</p>
            </div>
            <div className="w-px bg-zinc-800/40" />
            <div className="flex-1 text-center">
              <p className="text-3xl font-bold font-heading tabular-nums text-zinc-400">{negTime.mediana_dias}</p>
              <p className="text-[9px] text-zinc-600 mt-1">Mediana (dias)</p>
            </div>
          </div>
          {negTime.buckets?.length > 0 && (
            <div className="space-y-2">
              {negTime.buckets.map((b: any) => {
                const maxPct = Math.max(...negTime.buckets.map((x: any) => x.pct), 1)
                return (
                  <div key={b.range}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[10px] text-zinc-400">{b.range}</span>
                      <span className="text-[10px] tabular-nums text-zinc-500">{b.count} ({b.pct}%)</span>
                    </div>
                    <div className="h-[3px] bg-zinc-800/40 rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-zinc-500" style={{ width: `${(b.pct / maxPct) * 100}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* ACUMULADO + SCORING */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="card-refined p-5">
          <SL>Faturamento Acumulado vs Ritmo Ideal</SL>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={cumData} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
              <defs>
                <linearGradient id="gReal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#e4e4e7" stopOpacity={0.08} />
                  <stop offset="95%" stopColor="#e4e4e7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" />
              <XAxis dataKey="date" tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fill: "#52525b", fontSize: 9 }} tickFormatter={fmtK} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={TT} formatter={(v: any, name: any) => [fmt(Number(v)), name === "realizado" ? "Realizado" : "Ideal"]} />
              <ReferenceLine y={metas.faturamento} stroke="#22c55e" strokeDasharray="6 3" strokeWidth={1} strokeOpacity={0.3} />
              <Area type="monotone" dataKey="ideal" stroke="#3f3f46" strokeDasharray="4 4" strokeWidth={1} fill="none" dot={false} />
              <Area type="monotone" dataKey="realizado" stroke="#a1a1aa" strokeWidth={2} fill="url(#gReal)" dot={false} activeDot={{ r: 3, fill: "#e4e4e7" }} />
            </AreaChart>
          </ResponsiveContainer>
          <div className="flex justify-center gap-6 mt-3">
            <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-400 rounded" /> Realizado</span>
            <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-700 rounded border-dashed" /> Ideal</span>
          </div>
        </div>

        <div className="card-refined p-5">
          <SL>Qualificacao de Leads</SL>
          <div className="space-y-3">
            {(lead_scoring || []).sort((a: any, b: any) => b.value - a.value).map((s: any) => {
              const total = (lead_scoring || []).reduce((sum: number, x: any) => sum + x.value, 0)
              const pct = total > 0 ? Math.round((s.value / total) * 100) : 0
              const color = SCORING_COLORS[s.label] || "#52525b"
              return (
                <div key={s.label}>
                  <div className="flex justify-between mb-1">
                    <span className="text-[11px] text-zinc-400">{s.label}</span>
                    <span className="text-[11px] tabular-nums">{s.value} <span className="text-zinc-600">({pct}%)</span></span>
                  </div>
                  <div className="h-[3px] bg-zinc-800/40 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* COMPARECIMENTO + PERDA */}
      <div className="grid md:grid-cols-2 gap-4">
        {attendance?.available && (
          <div className="card-refined p-5">
            <SL>Comparecimento · {attendance.total} calls · {attendance.taxa_comparecimento}%</SL>
            <div className="space-y-2">
              {(attendance.breakdown || []).map((b: any) => {
                const isGood = b.status === "Compareceu"
                const isBad = b.status === "Não Compareceu" || b.status === "Perdido"
                return (
                  <div key={b.status}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[10px] text-zinc-400">{b.status}</span>
                      <span className="text-[10px] tabular-nums" style={{ color: isGood ? "#22c55e" : isBad ? "#ef4444" : "#71717a" }}>{b.count} ({b.pct}%)</span>
                    </div>
                    <div className="h-[3px] bg-zinc-800/40 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${b.pct}%`, background: isGood ? "#22c55e" : isBad ? "#ef4444" : "#52525b" }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {lossReasons?.available && (
          <div className="card-refined p-5">
            <SL>Motivos de Perda · {lossReasons.total} leads</SL>
            <div className="space-y-2">
              {(lossReasons.reasons || []).slice(0, 5).map((r: any) => {
                const max = (lossReasons.reasons || [])[0]?.count || 1
                return (
                  <div key={r.reason}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[10px] text-zinc-400 truncate max-w-[220px]">{r.reason}</span>
                      <span className="text-[10px] tabular-nums text-zinc-500">{r.count} ({r.pct}%)</span>
                    </div>
                    <div className="h-[3px] bg-zinc-800/40 rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-zinc-600" style={{ width: `${(r.count / max) * 100}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* EVOLUCAO DIARIA */}
      <div className="card-refined p-5">
        <div className="flex items-center justify-between mb-4">
          <SL>Evolucao Diaria</SL>
          <div className="flex gap-4 text-[10px] tabular-nums text-zinc-500">
            <span>{daily_trend.reduce((s, d) => s + d.leads, 0)} leads</span>
            <span>{daily_trend.reduce((s, d) => s + d.agendamentos, 0)} agend</span>
            <span>{daily_trend.reduce((s, d) => s + d.vendas, 0)} vendas</span>
          </div>
        </div>
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={daily_trend} margin={{ top: 10, right: 10, bottom: 5, left: 10 }}>
            <defs>
              <linearGradient id="gL" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#71717a" stopOpacity={0.12} />
                <stop offset="95%" stopColor="#71717a" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gA" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#a1a1aa" stopOpacity={0.1} />
                <stop offset="95%" stopColor="#a1a1aa" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gV" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#e4e4e7" stopOpacity={0.1} />
                <stop offset="95%" stopColor="#e4e4e7" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" />
            <XAxis dataKey="date" tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={TT} />
            <Area type="monotone" dataKey="leads" name="Leads" stroke="#71717a" strokeWidth={1.5} fill="url(#gL)" dot={false} activeDot={{ r: 3, fill: "#71717a" }} />
            <Area type="monotone" dataKey="agendamentos" name="Agend." stroke="#a1a1aa" strokeWidth={1.5} fill="url(#gA)" dot={false} activeDot={{ r: 3, fill: "#a1a1aa" }} />
            <Area type="monotone" dataKey="vendas" name="Vendas" stroke="#e4e4e7" strokeWidth={2} fill="url(#gV)" dot={false} activeDot={{ r: 3, fill: "#e4e4e7" }} />
          </AreaChart>
        </ResponsiveContainer>
        <div className="flex justify-center gap-6 mt-3">
          <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-600 rounded" /> Leads</span>
          <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-400 rounded" /> Agend.</span>
          <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[2px] bg-zinc-200 rounded" /> Vendas</span>
        </div>
      </div>
    </div>
  )
}
