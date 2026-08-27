"use client"

/**
 * Time — v6
 * Monocromatico. Cor apenas como sinal de ritmo.
 */

import { useState, useEffect } from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { DashboardData } from "@/lib/types"
import { fmt, fmtNum } from "@/lib/format"
import { canonicalizarCloser, canonicalizarSdr, ehGuardia, papelDe } from "@/lib/types/roster"
import { AlertTriangle } from "lucide-react"

function SL({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-medium mb-4">{children}</p>
}

function ritmoCalc(pct: number, elapsed: number, total: number) {
  const expected = total > 0 ? Math.round((elapsed / total) * 100) : 0
  const diff = Math.round(pct - expected)
  const color = diff >= 5 ? "#22c55e" : diff >= -5 ? "#71717a" : diff >= -15 ? "#f59e0b" : "#ef4444"
  return { diff, color, label: `${diff >= 0 ? "+" : ""}${diff} p.p.`, expected }
}

function statusFromRitmo(diff: number) {
  if (diff >= 5) return { color: "#22c55e", label: "ACIMA" }
  if (diff >= -5) return { color: "#71717a", label: "NO RITMO" }
  if (diff >= -15) return { color: "#f59e0b", label: "ATENCAO" }
  return { color: "#ef4444", label: "CRITICO" }
}

// Limpeza por roster (mesma fonte de verdade da Aquisição). A planilha comercial
// traz grafias variantes, handles de Slack, "Não atribuído" e gente no cargo errado.
// canon: resolve nome canônico (ou null); drop: remove cargo errado; keepUnknown:
// mantém nomes fora do roster (ex.: SDR novo ainda não cadastrado). Funde duplicatas
// somando campos aditivos.
function cleanAgg<T extends { name?: string }>(
  rows: T[],
  canon: (name: string) => string | null,
  opts: { drop?: (name: string) => boolean; keepUnknown?: boolean } = {},
): T[] {
  const byName = new Map<string, T>()
  for (const r of rows ?? []) {
    const raw = String(r.name ?? "").trim()
    if (!raw || raw.startsWith("<@") || raw === "Não atribuído" || raw === "Sem Negócio") continue
    if (opts.drop?.(raw)) continue
    const c = canon(raw)
    if (c === null && !opts.keepUnknown) continue
    const name = c ?? raw
    const cur = byName.get(name)
    if (!cur) { byName.set(name, { ...r, name } as T); continue }
    const rr = r as Record<string, unknown>
    const cc = cur as Record<string, unknown>
    for (const k of ["vendas", "faturamento", "agendamentos", "cash"]) {
      if (typeof rr[k] === "number") cc[k] = ((cc[k] as number) || 0) + (rr[k] as number)
    }
    for (const k of ["pct_meta_fat", "pct_meta_agend"]) {
      if (typeof rr[k] === "number") cc[k] = Math.max((cc[k] as number) || 0, rr[k] as number)
    }
  }
  return [...byName.values()]
}

// ── Componentes visuais do redesign (Equipe) ──
function avatarInitials(name: string) {
  return name.startsWith("@") ? "#" : name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("")
}

function Avatar({ name, role, size = 26 }: { name: string; role: "closer" | "sdr"; size?: number }) {
  const rgb = role === "closer" ? "99,102,241" : "6,182,212"
  return (
    <div
      className="grid shrink-0 place-items-center rounded-full font-bold"
      style={{ width: size, height: size, background: `rgba(${rgb},0.12)`, border: `1px solid rgba(${rgb},0.25)`, fontSize: size * 0.36, color: role === "closer" ? "#a5b4fc" : "#22d3ee" }}
    >
      {avatarInitials(name)}
    </div>
  )
}

function AlertBanner({ cc, sc }: { cc: number; sc: number }) {
  if (cc === 0 && sc === 0) return null
  return (
    <div
      className="flex items-center gap-2.5 rounded-r-lg px-3.5 py-2.5 text-[12px] text-zinc-400"
      style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.18)", borderLeft: "2px solid #ef4444" }}
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: "#ef4444" }} />
      <span>
        {cc > 0 && <><span style={{ color: "#f87171", fontWeight: 600 }}>{cc} closer{cc !== 1 ? "s" : ""}</span>{sc > 0 ? " e " : ""}</>}
        {sc > 0 && <span style={{ color: "#f87171", fontWeight: 600 }}>{sc} SDR{sc !== 1 ? "s" : ""}</span>}{" "}com ritmo crítico
      </span>
    </div>
  )
}

function SectionDivider({ role, count, stat }: { role: "CLOSERS" | "SDRs"; count: number; stat: string }) {
  const ac = role === "CLOSERS" ? "#a5b4fc" : "#22d3ee"
  return (
    <div className="flex items-center gap-2.5">
      <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: ac, boxShadow: `0 0 6px ${ac}` }} />
      <span className="whitespace-nowrap text-[9.5px] font-bold uppercase tracking-[0.2em]" style={{ color: ac }}>{role}</span>
      <span className="text-[10px] text-zinc-600">·</span>
      <span className="whitespace-nowrap text-[10px] text-zinc-600">{count} membros</span>
      <div className="h-px flex-1 bg-white/[0.07]" />
      <span className="whitespace-nowrap text-[13px] font-bold tabular-nums text-zinc-300">{stat}</span>
    </div>
  )
}

function Podium<T>({ items, getName, getVal, fmtVal, getSub }: {
  items: T[]; getName: (p: T) => string; getVal: (p: T) => number; fmtVal: (v: number) => string; getSub: (p: T) => string
}) {
  if (items.length < 3) return null
  const GOLD = "#f59e0b", SLV = "#9ca3af", BRZ = "#b45309"
  const pos = [
    { p: items[1], h: 68, c: SLV, lbl: "2°" },
    { p: items[0], h: 100, c: GOLD, lbl: "1°" },
    { p: items[2], h: 50, c: BRZ, lbl: "3°" },
  ]
  return (
    <div className="grid grid-cols-3 items-end gap-2">
      {pos.map(({ p, h, c, lbl }) => (
        <div key={lbl} className="text-center">
          <div className="mb-1 text-[9px] font-bold tracking-[0.12em]" style={{ color: c }}>{lbl}</div>
          <div className="mb-1.5 truncate px-1 text-[11px] font-semibold text-zinc-300">{getName(p)}</div>
          <div className="flex flex-col items-center justify-center gap-1 rounded-t-md" style={{ height: h, background: `${c}1a`, border: `1px solid ${c}44`, borderBottom: "none" }}>
            <div className="font-extrabold tabular-nums" style={{ fontSize: lbl === "1°" ? 15 : 12, color: c }}>{fmtVal(getVal(p))}</div>
            <div className="px-1.5 text-center text-[9px] leading-snug text-zinc-600">{getSub(p)}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

function PersonCard({ name, role, mainValue, mainLabel, meta, pct, ritmo, extraLine }: {
  name: string; role: "closer" | "sdr"; mainValue: string; mainLabel: string; meta: string
  pct: number; ritmo: { diff: number; color: string; label: string; expected: number }
  extraLine?: string
}) {
  const st = statusFromRitmo(ritmo.diff)
  return (
    <div className="card-refined p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar name={name} role={role} size={24} />
          <p className="text-[12px] font-semibold truncate">{name}</p>
        </div>
        <span className="text-[8px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border"
          style={{ color: st.color, borderColor: `${st.color}30`, background: `${st.color}08` }}>
          {st.label}
        </span>
      </div>
      <p className="text-xl font-bold font-heading tabular-nums tracking-tight">{mainValue}</p>
      <p className="text-[9px] text-zinc-600 mt-0.5">{mainLabel}: {meta}</p>
      <div className="mt-3">
        <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all duration-700"
            style={{ width: `${Math.min(pct, 100)}%`, background: "#a1a1aa" }} />
        </div>
        <div className="flex justify-between mt-1">
          <span className="text-[9px] tabular-nums text-zinc-600">{pct}%</span>
          <span className="text-[9px] tabular-nums" style={{ color: ritmo.color }}>{ritmo.label}</span>
        </div>
      </div>
      {extraLine && <p className="text-[9px] text-zinc-600 mt-1.5 tabular-nums">{extraLine}</p>}
    </div>
  )
}

export function ViewTime({ data, year, month }: { data: DashboardData & { attendance?: any }; year: number; month: number }) {
  const { kpis, metas } = data

  const [calData, setCalData] = useState<any>(null)
  useEffect(() => {
    fetch(`/api/reunioes_data?year=${year}&month=${month}`)
      .then(r => { if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); return r.json() })
      .then(d => setCalData(d))
      .catch(() => {})
  }, [year, month])

  const [chamadasData, setChamadasData] = useState<any>(null)
  useEffect(() => {
    fetch(`/api/sdr_chamadas?year=${year}&month=${month}`)
      .then(r => { if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(); return r.json() })
      .then(d => setChamadasData(d))
      .catch(() => {})
  }, [year, month])

  const today = new Date()
  const startOfMonth = new Date(year, month - 1, 1)
  let diasElapsed = 0, diasTotal = 0
  for (let d = new Date(startOfMonth); d.getMonth() === month - 1; d.setDate(d.getDate() + 1)) {
    if (d.getDay() > 0 && d.getDay() < 6) { diasTotal++; if (d <= today) diasElapsed++ }
  }

  const taxaFechamento = kpis.total_agendamentos > 0 ? Math.round((kpis.volume_vendas / kpis.total_agendamentos) * 100) : 0
  const showRate = calData?.totals?.taxa_show || 0

  // Closers: só os canônicos do roster (resolve "Julia"→"Júlia Rocha";
  // descarta handles de Slack, "Não atribuído" e quem não é closer).
  const closers = cleanAgg(data.closers, (n) => canonicalizarCloser(n, { incluirEx: true })).map((c: any) => {
    const pctMeta = c.pct_meta_fat || 0
    const ritmo = ritmoCalc(pctMeta, diasElapsed, diasTotal)
    const ticket = c.vendas > 0 ? Math.round(c.faturamento / c.vendas) : 0
    const cal = calData?.by_closer?.find((x: any) => x.name === c.name)
    return { ...c, pctMeta, ritmo, ticket, cal }
  })
  // SDRs: resolve aliases (funde "Vitoria de Aguiar Camargo"→"Vitória Camargo"),
  // remove quem está no cargo errado (closers e Guardiãs CS) e mantém SDR fora
  // do roster (pass-through) pra não esconder gente nova.
  const sdrs = cleanAgg(data.sdrs, canonicalizarSdr, {
    drop: (n) => canonicalizarCloser(n, { incluirEx: true }) !== null || ehGuardia(n) || papelDe(n) === "ex",
    keepUnknown: true,
  }).map((s: any) => {
    const pctMeta = s.pct_meta_agend || 0
    const ritmo = ritmoCalc(pctMeta, diasElapsed, diasTotal)
    // campo renomeado no backend: faturamento_atribuido (deixa claro que não é receita própria)
    const faturamentoAtribuido = s.faturamento_atribuido ?? s.faturamento ?? 0
    return { ...s, faturamentoAtribuido, pctMeta, ritmo }
  })

  const closersByRitmo = [...closers].sort((a: any, b: any) => (b.ritmo?.diff || 0) - (a.ritmo?.diff || 0))
  const closersByTicket = [...closers].filter((c: any) => c.ticket > 0).sort((a: any, b: any) => (b.ticket || 0) - (a.ticket || 0))
  const sdrsByRitmo = [...sdrs].sort((a: any, b: any) => (b.ritmo?.diff || 0) - (a.ritmo?.diff || 0))
  // Pódio + section dividers (redesign): ordena por output e agrega totais/críticos.
  const closersByFat = [...closers].sort((a: any, b: any) => (b.faturamento || 0) - (a.faturamento || 0))
  const sdrsByAgend = [...sdrs].sort((a: any, b: any) => (b.agendamentos || 0) - (a.agendamentos || 0))
  const totalFatClosers = closers.reduce((s: number, c: any) => s + (c.faturamento || 0), 0)
  const totalAgendSdrs = sdrs.reduce((s: number, x: any) => s + (x.agendamentos || 0), 0)
  const closersCrit = diasElapsed >= 3 ? closers.filter((c: any) => c.ritmo.diff < -15).length : 0
  const sdrsCrit = diasElapsed >= 3 ? sdrs.filter((s: any) => s.ritmo.diff < -15).length : 0

  return (
    <div className="space-y-6 view-enter">

      {/* KPIs — uma linha limpa */}
      <div className="card-refined p-5">
        <div className="grid grid-cols-3 md:grid-cols-6 gap-6">
          {[
            { label: "Faturamento", value: fmt(kpis.faturamento), sub: `${metas.pct_faturamento}% meta` },
            { label: "Vendas", value: String(kpis.volume_vendas), sub: `meta: ${(metas as any).vendas || metas.fechamentos}` },
            { label: "Agendamentos", value: String(kpis.total_agendamentos), sub: `meta: ${metas.agendamentos}` },
            { label: "Conversao", value: `${taxaFechamento}%`, sub: "agend → venda" },
            { label: "Show Rate", value: showRate > 0 ? `${showRate}%` : "—", sub: calData ? "Cal.com" : "" },
            { label: "Dias Uteis", value: `${diasElapsed}/${diasTotal}` },
          ].map(k => (
            <div key={k.label}>
              <p className="text-[8px] uppercase tracking-[0.15em] text-zinc-600">{k.label}</p>
              <p className="text-lg font-bold font-heading tabular-nums mt-0.5">{k.value}</p>
              {k.sub && <p className="text-[9px] text-zinc-600">{k.sub}</p>}
            </div>
          ))}
        </div>
      </div>

      {/* Alertas — banner */}
      <AlertBanner cc={closersCrit} sc={sdrsCrit} />

      {/* Closers — divider + pódio + cards */}
      <div className="space-y-3">
        <SectionDivider role="CLOSERS" count={closers.length} stat={`${fmt(totalFatClosers)} faturado`} />
        <Podium items={closersByFat} getName={(c: any) => c.name} getVal={(c: any) => c.faturamento || 0} fmtVal={fmt} getSub={(c: any) => `${c.vendas}v · ticket ${fmt(c.ticket)}`} />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {closersByFat.map((c: any) => (
            <PersonCard key={c.name} name={c.name} role="closer" mainValue={fmt(c.faturamento)}
              mainLabel="Meta" meta={fmt(c.meta_fat || 0)} pct={c.pctMeta} ritmo={c.ritmo}
              extraLine={`${c.vendas}v · T: ${fmt(c.ticket)} · Conv: ${c.conversao}%${c.cal ? ` · Show: ${c.cal.taxa_show}%` : ""}`} />
          ))}
        </div>
      </div>

      {/* Reunioes & Conversoes */}
      {calData?.by_closer?.length > 0 && (
        <div className="card-refined p-5">
          <div className="flex items-center justify-between mb-4">
            <SL>Reunioes & Conversoes — Closers</SL>
            <div className="flex gap-4 text-[10px] tabular-nums text-zinc-500">
              <span>{calData.totals?.bookings || 0} agendadas</span>
              <span>{calData.totals?.realizados || 0} realizadas</span>
              <span style={{ color: (calData.totals?.taxa_show || 0) >= 75 ? "#22c55e" : (calData.totals?.taxa_show || 0) >= 60 ? "#f59e0b" : "#ef4444" }}>
                {calData.totals?.taxa_show || 0}% show rate
              </span>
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
      )}

      {/* SDRs — divider + pódio + cards */}
      <div className="space-y-3">
        <SectionDivider role="SDRs" count={sdrs.length} stat={`${totalAgendSdrs} agendamentos`} />
        <Podium items={sdrsByAgend} getName={(s: any) => s.name} getVal={(s: any) => s.agendamentos || 0} fmtVal={(v) => `${v} agend.`} getSub={(s: any) => `${s.leads} leads · ${s.taxa_conversao || 0}% conv.`} />
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {sdrsByAgend.map((s: any) => (
            <PersonCard key={s.name} name={s.name} role="sdr" mainValue={String(s.agendamentos)}
              mainLabel="Meta agend." meta={String(s.meta_agend || 0)} pct={s.pctMeta} ritmo={s.ritmo}
              extraLine={`${s.leads} leads · Conv: ${s.taxa_conversao}% · Fat. atrib.: ${s.faturamentoAtribuido > 0 ? "R$ " + (s.faturamentoAtribuido / 1000).toFixed(0) + "k" : "—"}`} />
          ))}
        </div>
      </div>

      {/* Esforço SDR — API4COM */}
      {chamadasData?.sdrs?.length > 0 && (
        <div className="card-refined p-5">
          <div className="flex items-center justify-between mb-4">
            <SL>Esforço SDR — Ligações API4COM</SL>
            <div className="flex gap-4 text-[10px] tabular-nums text-zinc-500">
              <span>{fmtNum(chamadasData.sdrs.reduce((a: number, s: any) => a + s.tentativas, 0))} tentativas</span>
              <span>{fmtNum(chamadasData.sdrs.reduce((a: number, s: any) => a + s.atendidas, 0))} atendidas</span>
              <span>R$ {fmtNum(Math.round(chamadasData.sdrs.reduce((a: number, s: any) => a + (s.custo_total || 0), 0)))}</span>
            </div>
          </div>
          <div className="space-y-2">
            {chamadasData.sdrs.map((s: any) => {
              const atendCor = s.taxa_atendimento >= 50 ? "#22c55e" : s.taxa_atendimento >= 30 ? "#f59e0b" : "#ef4444"
              const lpl = s.ligacoes_por_lead
              const lplCor = lpl >= 1.5 ? "#22c55e" : lpl >= 0.8 ? "#71717a" : "#f59e0b"
              return (
                <div key={s.sdr_id} className="flex items-center gap-4 py-2 border-b border-zinc-800/30 last:border-0">
                  <span className="text-[11px] font-medium w-32 truncate">{s.sdr}</span>
                  <div className="flex-1 grid grid-cols-6 gap-2 text-center">
                    <div>
                      <p className="text-[11px] font-semibold tabular-nums">{fmtNum(s.leads_recebidos)}</p>
                      <p className="text-[8px] text-zinc-600">Leads</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold tabular-nums">{fmtNum(s.tentativas)}</p>
                      <p className="text-[8px] text-zinc-600">Tentativas</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold tabular-nums">{fmtNum(s.atendidas)}</p>
                      <p className="text-[8px] text-zinc-600">Atendidas</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold tabular-nums" style={{ color: atendCor }}>{s.taxa_atendimento}%</p>
                      <p className="text-[8px] text-zinc-600">Atend.</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold tabular-nums" style={{ color: lplCor }}>{lpl.toFixed(2)}</p>
                      <p className="text-[8px] text-zinc-600">Lig/Lead</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold tabular-nums">{fmtNum(s.agendamentos)}</p>
                      <p className="text-[8px] text-zinc-600">Agend.</p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Distribuição de qualificação dos leads contatados */}
          {chamadasData.qualificacao && Object.keys(chamadasData.qualificacao).length > 0 && (
            <div className="mt-5 pt-4 border-t border-zinc-800/30">
              <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-600 mb-3">Qualificação dos leads contatados</p>
              <div className="space-y-1.5">
                {chamadasData.sdrs.map((s: any) => {
                  const dist = chamadasData.qualificacao[s.sdr_id] || {}
                  const total = Object.values(dist).reduce((a: number, b: any) => a + (b?.leads || 0), 0) as number
                  if (total === 0) return null
                  const order = ["Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado", "Sem ScoreLead"]
                  const palette: Record<string, string> = {
                    "Muito Qualificado":   "#22c55e",
                    "Qualificado":         "#84cc16",
                    "Neutro":              "#a1a1aa",
                    "Semi Desqualificado": "#f59e0b",
                    "Sem ScoreLead":       "#52525b",
                  }
                  return (
                    <div key={s.sdr_id} className="flex items-center gap-3">
                      <span className="text-[10px] text-zinc-500 w-32 truncate">{s.sdr}</span>
                      <div className="flex-1 h-3 rounded-sm overflow-hidden flex">
                        {order.filter(k => (dist[k]?.leads || 0) > 0).map(k => {
                          const pct = ((dist[k]?.leads || 0) / total) * 100
                          return (
                            <div key={k} className="h-full" style={{ width: `${pct}%`, background: palette[k] }} title={`${k}: ${dist[k].leads} leads`} />
                          )
                        })}
                      </div>
                      <span className="text-[10px] tabular-nums text-zinc-500 w-12 text-right">{total}</span>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {["Muito Qualificado", "Qualificado", "Neutro", "Semi Desqualificado", "Sem ScoreLead"].map(k => (
                  <div key={k} className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-sm" style={{ background: ({ "Muito Qualificado": "#22c55e", "Qualificado": "#84cc16", "Neutro": "#a1a1aa", "Semi Desqualificado": "#f59e0b", "Sem ScoreLead": "#52525b" } as Record<string, string>)[k] }} />
                    <span className="text-[9px] text-zinc-500">{k}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Rankings — tabular, sem firula */}
      <div className="grid md:grid-cols-3 gap-4">
        {[
          { title: "Closers — Ritmo", items: closersByRitmo.map((c: any) => ({ name: c.name, value: c.ritmo.label, color: c.ritmo.color })) },
          { title: "Closers — Ticket", items: closersByTicket.map((c: any) => ({ name: c.name, value: fmt(c.ticket), color: undefined as string | undefined })) },
          { title: "SDRs — Ritmo", items: sdrsByRitmo.map((s: any) => ({ name: s.name, value: s.ritmo.label, color: s.ritmo.color as string | undefined })) },
        ].map(r => (
          <div key={r.title} className="card-refined p-4">
            <p className="text-[9px] uppercase tracking-[0.15em] text-zinc-600 mb-3">{r.title}</p>
            <div className="space-y-2">
              {r.items.map((item, i) => (
                <div key={item.name} className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-400">
                    <span className="text-zinc-600 tabular-nums w-4 inline-block">{i + 1}.</span> {item.name}
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums" style={item.color ? { color: item.color } : undefined}>
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Funil gargalo */}
      <div className="card-refined p-5">
        <SL>Funil — Gargalo</SL>
        <div className="space-y-1">
          {[
            { name: "Leads", value: kpis.total_leads },
            { name: "MQL", value: kpis.total_mql },
            { name: "Agendamentos", value: kpis.total_agendamentos },
            { name: "Vendas", value: kpis.volume_vendas },
          ].map((s, i, arr) => {
            const max = arr[0].value || 1
            const prev = i > 0 ? arr[i-1].value : 0
            const conv = prev > 0 ? Math.round((s.value / prev) * 100) : 0
            return (
              <div key={s.name}>
                {i > 0 && <p className="text-center text-[9px] py-0.5 text-zinc-600 tabular-nums">{conv}% ↓</p>}
                <div className="flex items-center gap-3">
                  <span className="w-20 text-[10px] text-zinc-500">{s.name}</span>
                  <div className="flex-1 h-6 rounded bg-zinc-800/30">
                    <div className="h-full rounded flex items-center px-3" style={{ width: `${Math.max((s.value/max)*100, 6)}%`, background: "rgba(255,255,255,0.04)" }}>
                      <span className="text-[10px] font-semibold tabular-nums">{fmtNum(s.value)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
