"use client"

import { useState, useEffect } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useCounter } from "@/hooks/use-counter"
import { fmt } from "@/lib/format"

function SL({ children }: { children: string }) {
  return <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-3">{children}</p>
}

function statusColor(pct: number): string {
  if (pct >= 80) return "#16a34a"
  if (pct >= 60) return "#f97316"
  if (pct >= 40) return "#eab308"
  return "#dc2626"
}

// Chips do cruzamento reuniões × Zoho
const FLAG_STYLE: Record<string, { c: string; t: string }> = {
  ok: { c: "#22c55e", t: "ok" },
  ganho: { c: "#22c55e", t: "ganho" },
  travado: { c: "#fb923c", t: "travado" },
  sem_card: { c: "#f87171", t: "sem card" },
  sem_agendamento: { c: "#fbbf24", t: "sem agend." },
  perdido: { c: "#a1a1aa", t: "perdido" },
}
function FlagChip({ flag }: { flag: string }) {
  const x = FLAG_STYLE[flag] || { c: "#a1a1aa", t: flag }
  return (
    <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
      style={{ color: x.c, background: `${x.c}1a`, border: `1px solid ${x.c}33` }}>{x.t}</span>
  )
}
const BUCKET_COLOR: Record<string, string> = {
  ganho: "#22c55e", avancou: "#818cf8", perdido: "#a1a1aa", inicial: "#fbbf24", sem_card: "#52525b",
}
function CalStatus({ s }: { s: string | null }) {
  if (!s) return <span className="text-[10px] text-zinc-600">só Zoho</span>
  const m: Record<string, { c: string; t: string }> = {
    realizada: { c: "#16a34a", t: "realizada" },
    no_show: { c: "#dc2626", t: "no-show" },
    pendente: { c: "#a1a1aa", t: "pendente" },
  }
  const x = m[s] || { c: "#a1a1aa", t: s }
  return <span className="text-[11px] font-medium" style={{ color: x.c }}>{x.t}</span>
}

export function ViewReunioes({ year, month }: { year: number; month: number }) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    fetch(`/api/reunioes_data?year=${year}&month=${month}`)
      .then(r => {
        if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error("not json")
        return r.json()
      })
      .then(d => { setData(d); setLoading(false) })
      .catch(() => { setData(null); setLoading(false) })
  }, [year, month])

  if (loading) return (
    <div className="space-y-4 view-enter">
      <div className="grid grid-cols-4 gap-3">{[1,2,3,4].map(i => <div key={i} className="skeleton h-24 rounded-lg" />)}</div>
      <div className="skeleton h-60 rounded-lg" />
    </div>
  )

  if (!data?.available) return (
    <div className="p-6 bg-secondary rounded-lg text-muted-foreground text-sm">
      Sem dados de reunioes. Verifique se a chave CAL_API_KEY esta configurada.
    </div>
  )

  const t = data.totals || {}
  const closers = data.by_closer || []

  return (
    <div className="space-y-5 view-enter">

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KPI label="Reunioes Agendadas" value={t.bookings} />
        <KPI label="Realizadas" value={t.realizados} color="#16a34a" />
        <KPI label="No-Show" value={t.no_show} color="#dc2626" />
        <KPI label="Canceladas" value={t.cancelados} color="#eab308" />
        <KPI label="Taxa de Show" value={t.taxa_show} suffix="%" color={statusColor(t.taxa_show)} />
      </div>

      {/* Funil cruzado reuniões × cards do Zoho */}
      {data.cross?.funnel && (() => {
        const f = data.cross.funnel
        const m = data.cross.meta || {}
        const steps = [
          { label: "Agendado", value: f.agendado, color: "#a1a1aa", sub: "reuniões no mês" },
          { label: "Compareceu", value: f.compareceu, color: "#0ea5e9", sub: `${f.taxa_show}% show` },
          { label: "Avançou no Zoho", value: f.avancou, color: "#818cf8", sub: `${f.taxa_avanco}% de quem veio` },
          { label: "Ganho", value: f.ganho, color: "#22c55e", sub: f.fat_ganho > 0 ? fmt(f.fat_ganho) : `${f.taxa_ganho}%` },
        ]
        return (
          <Card>
            <CardContent className="p-5">
              <SL>Funil Reunioes x Zoho</SL>
              <div className="flex items-center gap-1">
                {steps.map((s, i) => (
                  <div key={s.label} className="flex flex-1 items-center gap-1">
                    <div className="flex-1 rounded-xl border border-white/[0.07] p-3"
                      style={{ background: "rgba(255,255,255,.022)", borderTopWidth: 2, borderTopColor: `${s.color}55` }}>
                      <p className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: s.color }}>{s.label}</p>
                      <p className="mt-1 text-[24px] font-bold tabular-nums text-zinc-50">{s.value}</p>
                      <p className="text-[10px] text-zinc-500">{s.sub}</p>
                    </div>
                    {i < steps.length - 1 && <span className="text-zinc-600">→</span>}
                  </div>
                ))}
              </div>
              {(m.sem_card > 0 || m.sem_agendamento > 0 || m.travados > 0) && (
                <p className="mt-3 flex flex-wrap gap-x-4 text-[11px]">
                  {m.sem_card > 0 && <span className="text-rose-300">⚠ {m.sem_card} sem card no Zoho</span>}
                  {m.sem_agendamento > 0 && <span className="text-amber-300">⚠ {m.sem_agendamento} sem agendamento no cal.com</span>}
                  {m.travados > 0 && <span className="text-orange-300">⚠ {m.travados} travados pós-reunião</span>}
                </p>
              )}
            </CardContent>
          </Card>
        )
      })()}

      {/* Reconciliação — todas as reuniões do mês × card atual do Zoho */}
      {data.cross?.rows?.length > 0 && (
        <Card>
          <CardContent className="p-5">
            <SL>Reconciliacao — reunioes x card atual do Zoho</SL>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reunião</TableHead>
                  <TableHead>Quando</TableHead>
                  <TableHead>Closer</TableHead>
                  <TableHead>cal.com</TableHead>
                  <TableHead>Stage Zoho</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.cross.rows.map((r: any, i: number) => (
                  <TableRow key={`${r.name}-${i}`}>
                    <TableCell className="max-w-[180px] truncate font-medium" title={r.name}>{r.name}</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{r.when}</TableCell>
                    <TableCell className="text-muted-foreground">{r.closer}</TableCell>
                    <TableCell><CalStatus s={r.cal_status} /></TableCell>
                    <TableCell>
                      {r.stage ? (
                        <span className="text-[11px] font-medium" style={{ color: BUCKET_COLOR[r.bucket] || "#a1a1aa" }}>
                          {r.stage}{r.days_in_stage != null ? <span className="text-zinc-600"> · {r.days_in_stage}d</span> : null}
                        </span>
                      ) : <span className="text-zinc-600">—</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.amount > 0 ? fmt(r.amount) : "—"}</TableCell>
                    <TableCell><FlagChip flag={r.flag} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Cards por Closer */}
      <SL>Performance por Closer</SL>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {closers.map((c: any) => {
          const showColor = statusColor(c.taxa_show)
          return (
            <Card key={c.name} className="card-hover">
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[13px] font-semibold truncate">{c.name}</p>
                  <span className="text-[10px] font-bold tabular-nums" style={{ color: showColor }}>
                    {c.taxa_show}%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 mb-2">
                  <div className="text-center">
                    <p className="text-lg font-bold tabular-nums">{c.agendados}</p>
                    <p className="text-[9px] text-muted-foreground">Agendados</p>
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-bold tabular-nums" style={{ color: "#16a34a" }}>{c.realizados}</p>
                    <p className="text-[9px] text-muted-foreground">Realizadas</p>
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-bold tabular-nums" style={{ color: "#dc2626" }}>{c.no_show}</p>
                    <p className="text-[9px] text-muted-foreground">No-Show</p>
                  </div>
                </div>

                <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${c.taxa_show}%`, background: showColor }} />
                </div>

                {c.pendentes > 0 && (
                  <p className="text-[10px] text-muted-foreground mt-1">{c.pendentes} pendentes</p>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Tabela detalhada */}
      <Card>
        <CardContent className="p-5">
          <SL>Detalhamento por Closer</SL>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Closer</TableHead>
                <TableHead className="text-right">Agendados</TableHead>
                <TableHead className="text-right">Realizadas</TableHead>
                <TableHead className="text-right">No-Show</TableHead>
                <TableHead className="text-right">Pendentes</TableHead>
                <TableHead className="text-right">Taxa Show</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {closers.map((c: any) => (
                <TableRow key={c.name}>
                  <TableCell className="font-semibold">{c.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.agendados}</TableCell>
                  <TableCell className="text-right tabular-nums" style={{ color: "#16a34a" }}>{c.realizados}</TableCell>
                  <TableCell className="text-right tabular-nums" style={{ color: "#dc2626" }}>{c.no_show}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{c.pendentes}</TableCell>
                  <TableCell className="text-right">
                    <span className="font-semibold tabular-nums" style={{ color: statusColor(c.taxa_show) }}>
                      {c.taxa_show}%
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Proximas reunioes (pendentes) */}
      {closers.some((c: any) => c.leads?.some((l: any) => l.status === "pendente")) && (
        <Card>
          <CardContent className="p-5">
            <SL>Proximas Reunioes</SL>
            <div className="space-y-1">
              {closers.flatMap((c: any) =>
                (c.leads || [])
                  .filter((l: any) => l.status === "pendente")
                  .map((l: any, i: number) => (
                    <div key={`${c.name}-${i}`} className="flex items-center justify-between py-1 border-b border-border/30 last:border-b-0">
                      <div>
                        <span className="text-[12px] font-medium">{l.name}</span>
                        <span className="text-[10px] text-muted-foreground ml-2">→ {c.name}</span>
                      </div>
                      <span className="text-[11px] tabular-nums text-muted-foreground">{l.date}</span>
                    </div>
                  ))
              ).slice(0, 15)}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Sheets reference */}
      {data.sheets?.total > 0 && (
        <p className="text-[10px] text-muted-foreground">
          Referencia Sheets: {data.sheets.total} agendamentos registrados na planilha
        </p>
      )}
    </div>
  )
}

function KPI({ label, value, suffix, color }: { label: string; value: number; suffix?: string; color?: string }) {
  const animated = useCounter(value || 0)
  return (
    <Card className="card-hover">
      <CardContent className="p-3">
        <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold font-heading tabular-nums" style={color ? { color } : undefined}>
          {animated}{suffix}
        </p>
      </CardContent>
    </Card>
  )
}
