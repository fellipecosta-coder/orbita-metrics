"use client"

/**
 * Funil — Analise de Perfil
 * Score vs Conversao | Produto por SDR | Desqualificados vs Vendas
 */

import { useState, useEffect } from "react"
import { useFunnelAnalysis } from "@/hooks/use-funnel-analysis"
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, Cell, PieChart, Pie,
} from "recharts"
import { fmt, fmtNum, fmtK } from "@/lib/format"
import type { FunnelAnalysisData } from "@/lib/types"

type Tab = "score" | "produto" | "perfil"

function SL({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-medium mb-4">{children}</p>
}

const TT = { background: "#0a0a0c", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 8, color: "#e4e4e7", fontSize: 11 }

const SCORE_COLORS: Record<string, string> = {
  "Muito Qualificado": "#e4e4e7",
  "Qualificado": "#a1a1aa",
  "Neutro": "#71717a",
  "Semi Desqualificado": "#52525b",
  "Desconhecido": "#3f3f46",
}

const PRODUCT_COLORS = ["#e4e4e7", "#a1a1aa", "#71717a", "#52525b", "#3f3f46"]

function signal(pct: number): string {
  if (pct >= 15) return "#22c55e"
  if (pct >= 8) return "#f59e0b"
  return "#ef4444"
}

// Thresholds de conversao (PRD §8) — cor de sinal por faixa
function convAgendSignal(p: number): string {
  if (p >= 15) return "#22c55e"
  if (p >= 10) return "#f59e0b"
  return "#ef4444"
}
function convVendaSignal(p: number): string {
  if (p >= 18) return "#22c55e"
  if (p >= 12) return "#f59e0b"
  return "#ef4444"
}

function TabScoreConversion({ data }: { data: FunnelAnalysisData }) {
  const { score_by_stage } = data
  const convData = score_by_stage.conversion_by_score

  return (
    <div className="space-y-6">
      {/* Recorte por Qualificacao (PRD §5.2.3) — funil por tier de score, dado real de conversion_by_score */}
      <div className="card-refined p-5">
        <SL>Recorte por Qualificacao</SL>
        {convData.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b border-zinc-800/40">
                    <th className="text-left py-2 text-zinc-500 font-medium">Qualificacao</th>
                    <th className="text-right py-2 text-zinc-500 font-medium px-3">Leads</th>
                    <th className="text-right py-2 text-zinc-500 font-medium px-3">Agend.</th>
                    <th className="text-right py-2 text-zinc-500 font-medium px-3">Conv. Lead→Agend</th>
                    <th className="text-right py-2 text-zinc-500 font-medium px-3">Vendas</th>
                    <th className="text-right py-2 text-zinc-500 font-medium px-3">Conv. Agend→Venda</th>
                  </tr>
                </thead>
                <tbody>
                  {convData.map(c => {
                    const convVenda = c.agendamentos > 0 ? Math.round((c.vendas / c.agendamentos) * 1000) / 10 : 0
                    return (
                      <tr key={c.score} className="border-b border-zinc-800/20">
                        <td className="py-2.5">
                          <span className="inline-flex items-center gap-2 text-zinc-300">
                            <span className="h-2 w-2 rounded-full" style={{ background: SCORE_COLORS[c.score] || "#52525b" }} />
                            {c.score}
                          </span>
                        </td>
                        <td className="text-right py-2.5 tabular-nums px-3">{fmtNum(c.leads)}</td>
                        <td className="text-right py-2.5 tabular-nums px-3">{fmtNum(c.agendamentos)}</td>
                        <td className="text-right py-2.5 tabular-nums px-3" style={{ color: convAgendSignal(c.taxa_agendamento) }}>
                          {c.taxa_agendamento.toFixed(1).replace(".", ",")}%
                        </td>
                        <td className="text-right py-2.5 tabular-nums px-3">{fmtNum(c.vendas)}</td>
                        <td className="text-right py-2.5 tabular-nums px-3" style={{ color: convVendaSignal(convVenda) }}>
                          {convVenda.toFixed(1).replace(".", ",")}%
                        </td>
                      </tr>
                    )
                  })}
                  {(() => {
                    const t = convData.reduce(
                      (a, c) => ({ leads: a.leads + c.leads, agend: a.agend + c.agendamentos, vendas: a.vendas + c.vendas }),
                      { leads: 0, agend: 0, vendas: 0 }
                    )
                    const cAg = t.leads > 0 ? Math.round((t.agend / t.leads) * 1000) / 10 : 0
                    const cVe = t.agend > 0 ? Math.round((t.vendas / t.agend) * 1000) / 10 : 0
                    return (
                      <tr className="border-t border-zinc-700/50">
                        <td className="py-2.5 font-semibold text-zinc-300">Total</td>
                        <td className="text-right py-2.5 tabular-nums px-3 font-semibold">{fmtNum(t.leads)}</td>
                        <td className="text-right py-2.5 tabular-nums px-3 font-semibold">{fmtNum(t.agend)}</td>
                        <td className="text-right py-2.5 tabular-nums px-3 font-semibold" style={{ color: convAgendSignal(cAg) }}>
                          {cAg.toFixed(1).replace(".", ",")}%
                        </td>
                        <td className="text-right py-2.5 tabular-nums px-3 font-semibold">{fmtNum(t.vendas)}</td>
                        <td className="text-right py-2.5 tabular-nums px-3 font-semibold" style={{ color: convVendaSignal(cVe) }}>
                          {cVe.toFixed(1).replace(".", ",")}%
                        </td>
                      </tr>
                    )
                  })()}
                </tbody>
              </table>
            </div>
            <p className="text-[9px] text-zinc-600 mt-3">
              Conversoes sobre leads do periodo. Reunioes realizadas e show% por tier nao tem fonte segmentada por score — ver Comparecimento (global) em Operacional.
            </p>
          </>
        ) : (
          <p className="text-zinc-600 text-sm">Sem dados de score no periodo</p>
        )}
      </div>

      {/* Conversion rate by score */}
      <div className="card-refined p-5">
        <SL>Taxa de Conversao por Score</SL>
        {convData.length > 0 ? (
          <>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={convData} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" />
                <XAxis dataKey="score" tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fill: "#52525b", fontSize: 9 }} tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TT} formatter={(v: any, name: any) => {
                  const labels: Record<string, string> = { taxa_agendamento: "Agendamento", taxa_venda: "Venda", taxa_desqualificacao: "Desqualificacao" }
                  return [`${v}%`, labels[name] || name]
                }} />
                <Bar dataKey="taxa_agendamento" name="taxa_agendamento" fill="#a1a1aa" radius={[3, 3, 0, 0]} barSize={18} />
                <Bar dataKey="taxa_venda" name="taxa_venda" fill="#e4e4e7" radius={[3, 3, 0, 0]} barSize={18} />
                <Bar dataKey="taxa_desqualificacao" name="taxa_desqualificacao" fill="#52525b" radius={[3, 3, 0, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
            <div className="flex justify-center gap-6 mt-3">
              <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[3px] bg-zinc-400 rounded" /> Agendamento</span>
              <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[3px] bg-zinc-200 rounded" /> Venda</span>
              <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[3px] bg-zinc-600 rounded" /> Desqualificacao</span>
            </div>
          </>
        ) : (
          <p className="text-zinc-600 text-sm">Sem dados de score no periodo</p>
        )}
      </div>

      {/* Volume by score per stage */}
      <div className="card-refined p-5">
        <SL>Volume por Score em Cada Etapa</SL>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-zinc-800/40">
                <th className="text-left py-2 text-zinc-500 font-medium">Score</th>
                {convData.map(c => (
                  <th key={c.score} className="text-right py-2 text-zinc-500 font-medium px-3">{c.score}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {["leads", "agendamentos", "vendas", "desqualificados"].map(stage => {
                const labels: Record<string, string> = { leads: "Leads", agendamentos: "Agendamentos", vendas: "Vendas", desqualificados: "Desqualificados" }
                return (
                  <tr key={stage} className="border-b border-zinc-800/20">
                    <td className="py-2.5 text-zinc-400">{labels[stage]}</td>
                    {convData.map(c => (
                      <td key={c.score} className="text-right py-2.5 tabular-nums px-3">
                        {fmtNum((c as any)[stage])}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Score distribution per stage */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        {(["leads", "agendamentos", "vendas", "desqualificados"] as const).map(stage => {
          const stageData = score_by_stage.stages[stage] || {}
          const entries = Object.entries(stageData).sort((a, b) => b[1].count - a[1].count)
          const labels: Record<string, string> = { leads: "Leads", agendamentos: "Agendamentos", vendas: "Vendas", desqualificados: "Desqualificados" }
          const total = entries.reduce((s, [, v]) => s + v.count, 0)
          return (
            <div key={stage} className="card-refined p-4">
              <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-500 mb-3">{labels[stage]} ({total})</p>
              <div className="space-y-2">
                {entries.map(([score, stat]) => (
                  <div key={score}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[10px] text-zinc-400 truncate">{score}</span>
                      <span className="text-[10px] tabular-nums text-zinc-500">{stat.pct}%</span>
                    </div>
                    <div className="h-[3px] bg-zinc-800/40 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${stat.pct}%`, background: SCORE_COLORS[score] || "#52525b" }} />
                    </div>
                  </div>
                ))}
                {entries.length === 0 && <p className="text-[10px] text-zinc-700">Sem dados</p>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}


function TabProductBySdr({ data }: { data: FunnelAnalysisData }) {
  const { product_by_sdr } = data

  if (!product_by_sdr.available) {
    return <p className="text-zinc-600 text-sm p-6">Sem dados de produto/SDR no periodo</p>
  }

  const { sdrs, global_mix } = product_by_sdr

  return (
    <div className="space-y-6">
      {/* Global product mix */}
      <div className="card-refined p-5">
        <SL>Mix de Produto Global</SL>
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={global_mix}
                  dataKey="vendas"
                  nameKey="produto"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  innerRadius={40}
                  strokeWidth={1}
                  stroke="#18181b"
                >
                  {global_mix.map((_, i) => (
                    <Cell key={i} fill={PRODUCT_COLORS[i % PRODUCT_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TT} formatter={(v: any, name: any) => [fmtNum(Number(v)), name]} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex justify-center gap-4 mt-2">
              {global_mix.map((p, i) => (
                <span key={p.produto} className="text-[9px] text-zinc-600 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: PRODUCT_COLORS[i % PRODUCT_COLORS.length] }} />
                  {p.produto}
                </span>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            {global_mix.map((p, i) => (
              <div key={p.produto} className="flex items-center gap-3">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: PRODUCT_COLORS[i % PRODUCT_COLORS.length] }} />
                <div className="flex-1">
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[11px] text-zinc-400">{p.produto}</span>
                    <span className="text-[11px] tabular-nums">{p.vendas} vendas · {fmtK(p.faturamento)}</span>
                  </div>
                  <div className="flex gap-4 text-[9px] text-zinc-600">
                    <span>{p.pct}% das vendas</span>
                    <span>Ticket: {fmt(p.ticket_medio)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Per-SDR breakdown */}
      <div className="card-refined p-5">
        <SL>Produto por SDR</SL>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-zinc-800/40">
                <th className="text-left py-2 text-zinc-500 font-medium">SDR</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">Vendas</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">Faturamento</th>
                {product_by_sdr.products.map(p => (
                  <th key={p} className="text-right py-2 text-zinc-500 font-medium px-2">{p}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sdrs.map(sdr => (
                <tr key={sdr.sdr} className="border-b border-zinc-800/20">
                  <td className="py-2.5 text-zinc-300 font-medium">{sdr.sdr}</td>
                  <td className="text-right py-2.5 tabular-nums px-2">{sdr.total_vendas}</td>
                  <td className="text-right py-2.5 tabular-nums px-2">{fmtK(sdr.total_faturamento)}</td>
                  {sdr.products.map(p => (
                    <td key={p.produto} className="text-right py-2.5 tabular-nums px-2">
                      <span>{p.vendas}</span>
                      <span className="text-zinc-600 ml-1">({p.pct_vendas}%)</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stacked bar chart: product distribution per SDR */}
      <div className="card-refined p-5">
        <SL>Distribuicao de Produto por SDR</SL>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart
            data={sdrs.map(s => {
              const row: any = { sdr: s.sdr }
              s.products.forEach(p => { row[p.produto] = p.vendas })
              return row
            })}
            margin={{ top: 5, right: 20, bottom: 5, left: 10 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" />
            <XAxis dataKey="sdr" tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={TT} />
            {product_by_sdr.products.map((prod, i) => (
              <Bar key={prod} dataKey={prod} stackId="a" fill={PRODUCT_COLORS[i % PRODUCT_COLORS.length]} radius={i === product_by_sdr.products.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
        <div className="flex justify-center gap-4 mt-3">
          {product_by_sdr.products.map((p, i) => (
            <span key={p} className="text-[9px] text-zinc-600 flex items-center gap-1.5">
              <span className="w-3 h-[3px] rounded" style={{ background: PRODUCT_COLORS[i % PRODUCT_COLORS.length] }} /> {p}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}


function TabProfileComparison({ data }: { data: FunnelAnalysisData }) {
  const { profile_comparison: pc } = data

  return (
    <div className="space-y-6">
      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Total Leads", value: fmtNum(pc.total_leads) },
          { label: "Vendas", value: fmtNum(pc.total_sales), sub: `${pc.taxa_conversao_global}% conversao` },
          { label: "Desqualificados", value: fmtNum(pc.total_disqualified), sub: `${pc.taxa_desqualificacao_global}% do total` },
          { label: "Aproveitamento", value: `${(100 - pc.taxa_desqualificacao_global).toFixed(1)}%`, sub: "leads validos" },
        ].map(k => (
          <div key={k.label} className="card-refined p-4">
            <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-500 mb-2">{k.label}</p>
            <p className="text-xl font-bold font-heading tabular-nums">{k.value}</p>
            {k.sub && <p className="text-[9px] text-zinc-600 mt-1">{k.sub}</p>}
          </div>
        ))}
      </div>

      {/* Score comparison: sold vs disqualified */}
      <div className="card-refined p-5">
        <SL>Perfil de Score: Vendas vs Desqualificados</SL>
        {pc.score_comparison.length > 0 ? (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={pc.score_comparison} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" />
                <XAxis dataKey="score" tick={{ fill: "#52525b", fontSize: 9 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fill: "#52525b", fontSize: 9 }} tickFormatter={v => `${v}%`} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TT} formatter={(v: any, name: any) => [`${v}%`, name === "pct_vendas" ? "Vendas" : "Desqualificados"]} />
                <Bar dataKey="pct_vendas" name="pct_vendas" fill="#e4e4e7" radius={[3, 3, 0, 0]} barSize={24} />
                <Bar dataKey="pct_desqualificados" name="pct_desqualificados" fill="#52525b" radius={[3, 3, 0, 0]} barSize={24} />
              </BarChart>
            </ResponsiveContainer>
            <div className="flex justify-center gap-6 mt-3">
              <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[3px] bg-zinc-200 rounded" /> Vendas</span>
              <span className="text-[9px] text-zinc-600 flex items-center gap-1.5"><span className="w-3 h-[3px] bg-zinc-600 rounded" /> Desqualificados</span>
            </div>
          </>
        ) : (
          <p className="text-zinc-600 text-sm">Sem dados de comparacao</p>
        )}
      </div>

      {/* Ticket medio by score */}
      {pc.ticket_by_score.length > 0 && (
        <div className="card-refined p-5">
          <SL>Ticket Medio por Score</SL>
          <div className="space-y-3">
            {pc.ticket_by_score.map(t => {
              const maxTicket = Math.max(...pc.ticket_by_score.map(x => x.ticket_medio), 1)
              return (
                <div key={t.score}>
                  <div className="flex justify-between mb-1">
                    <span className="text-[11px] text-zinc-400">{t.score}</span>
                    <span className="text-[11px] tabular-nums">
                      {fmt(t.ticket_medio)} <span className="text-zinc-600">· {t.vendas} vendas · {fmtK(t.total_faturamento)}</span>
                    </span>
                  </div>
                  <div className="h-[4px] bg-zinc-800/40 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{
                      width: `${(t.ticket_medio / maxTicket) * 100}%`,
                      background: SCORE_COLORS[t.score] || "#52525b",
                    }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* SDR comparison */}
      <div className="card-refined p-5">
        <SL>Comparativo por SDR: Conversao vs Desqualificacao</SL>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-zinc-800/40">
                <th className="text-left py-2 text-zinc-500 font-medium">SDR</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">Leads</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">Vendas</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">Faturamento</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">Desq.</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">% Conv.</th>
                <th className="text-right py-2 text-zinc-500 font-medium px-2">% Desq.</th>
              </tr>
            </thead>
            <tbody>
              {pc.sdr_comparison.map(s => (
                <tr key={s.sdr} className="border-b border-zinc-800/20">
                  <td className="py-2.5 text-zinc-300 font-medium">{s.sdr}</td>
                  <td className="text-right py-2.5 tabular-nums px-2">{fmtNum(s.leads)}</td>
                  <td className="text-right py-2.5 tabular-nums px-2">{s.vendas}</td>
                  <td className="text-right py-2.5 tabular-nums px-2">{fmtK(s.faturamento)}</td>
                  <td className="text-right py-2.5 tabular-nums px-2">{s.desqualificados}</td>
                  <td className="text-right py-2.5 tabular-nums px-2" style={{ color: signal(s.taxa_conversao) }}>{s.taxa_conversao}%</td>
                  <td className="text-right py-2.5 tabular-nums px-2 text-zinc-500">{s.taxa_desqualificacao}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* DQ Reasons */}
      {pc.dq_reasons.length > 0 && (
        <div className="card-refined p-5">
          <SL>Motivos de Desqualificacao · {pc.total_disqualified} leads</SL>
          <div className="space-y-2">
            {pc.dq_reasons.map(r => {
              const max = pc.dq_reasons[0]?.count || 1
              return (
                <div key={r.reason}>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[10px] text-zinc-400 truncate max-w-[300px]">{r.reason}</span>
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
  )
}


// Cards de taxa de conversão entre estágios do funil — dado REAL de
// dashboard_data.funnel_conversions (mesma fonte usada em view-operacional).
function FunnelConversionCards({ year, month }: { year: number; month: number }) {
  const [convs, setConvs] = useState<Array<{ from: string; to: string; rate: number }>>([])

  useEffect(() => {
    const params = new URLSearchParams({ year: String(year), month: String(month), period: "month" })
    fetch(`/api/dashboard_data?${params}`)
      .then(r => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
      .then(d => { if (d?.funnel_conversions) setConvs(d.funnel_conversions) })
      .catch(() => {})
  }, [year, month])

  if (convs.length === 0) return null

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {convs.slice(0, 4).map((c) => {
        const color = c.rate >= 30 ? "#22c55e" : c.rate >= 15 ? "#f59e0b" : "#ef4444"
        return (
          <div key={`${c.from}-${c.to}`} className="card-refined p-4">
            <SL>{c.from} → {c.to}</SL>
            <div className="mt-1.5 text-[26px] font-bold tabular-nums" style={{ color }}>
              {typeof c.rate === "number" ? c.rate.toFixed(1).replace(".", ",") : c.rate}%
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ViewFunilAnalise({ year, month }: { year: number; month: number }) {
  const { data, loading, error } = useFunnelAnalysis(year, month)
  const [tab, setTab] = useState<Tab>("score")

  if (loading) {
    return (
      <div className="space-y-4 view-enter">
        {[1, 2, 3].map(i => (
          <div key={i} className="card-refined p-5 h-48 animate-pulse">
            <div className="h-3 w-32 bg-zinc-800 rounded mb-4" />
            <div className="h-full bg-zinc-900/50 rounded" />
          </div>
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <div className="card-refined p-6 text-center">
        <p className="text-signal-danger text-sm mb-2">{error}</p>
        <p className="text-zinc-600 text-xs">Verifique a conexao com o servidor</p>
      </div>
    )
  }

  if (!data || !data.available) {
    return (
      <div className="card-refined p-6 text-center">
        <p className="text-zinc-500 text-sm">Sem dados de analise de funil disponiveis</p>
      </div>
    )
  }

  const TAB_LABELS: Record<Tab, string> = {
    score: "Score vs Conversao",
    produto: "Produto por SDR",
    perfil: "Desqualificados vs Vendas",
  }

  return (
    <div className="space-y-5 view-enter">
      {/* Taxas de conversão entre estágios (dado real) */}
      <FunnelConversionCards year={year} month={month} />

      {/* Sub-tabs */}
      <div className="flex gap-0.5">
        {(["score", "produto", "perfil"] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.12em] rounded transition-colors duration-100 ${
              tab === t
                ? "bg-secondary text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}>
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      {tab === "score" && <TabScoreConversion data={data} />}
      {tab === "produto" && <TabProductBySdr data={data} />}
      {tab === "perfil" && <TabProfileComparison data={data} />}
    </div>
  )
}
