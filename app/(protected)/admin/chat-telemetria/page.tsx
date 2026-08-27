"use client"

import { useEffect, useState } from "react"
import { Activity, Clock, ThumbsUp, Wrench, AlertTriangle } from "lucide-react"
import { cn } from "@/lib/utils"

interface Summary {
  range: { days: number; since: string }
  totals: { queries: number; thumbs_up: number; thumbs_down: number }
  latency_ms: { p50: number; p95: number; avg: number }
  tokens: { avg_in: number; avg_out: number; total_in: number; total_out: number }
  series: Array<{ date: string; count: number }>
  tools: Array<{
    name: string
    count: number
    failures: number
    failure_rate: number
    avg_ms: number
    p95_ms: number
  }>
  models: Array<{ model: string; count: number }>
  top_users: Array<{ user_id: string; count: number }>
  recent_failures: Array<{
    id: number
    created_at: string
    user_id: string
    question: string
    failed_tools: Array<{ name: string; error?: string }>
  }>
}

function fmtNum(n: number): string {
  return n.toLocaleString("pt-BR")
}

function fmtMs(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}s`
  return `${n}ms`
}

function fmtPct(n: number): string {
  return `${(n * 100).toFixed(1)}%`
}

export default function ChatTelemetriaPage() {
  const [days, setDays] = useState(7)
  const [data, setData] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    setErr(null)
    void fetch(`/api/telemetry/chat?days=${days}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then((j: Summary) => setData(j))
      .catch((e) => setErr(e instanceof Error ? e.message : "erro"))
      .finally(() => setLoading(false))
  }, [days])

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-foreground">
            Telemetria do chat
          </h1>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            Performance, custo e qualidade do agente baseado em <code>query_telemetry</code>.
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-border bg-card p-1">
          {[1, 7, 30].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={cn(
                "rounded-full px-3 py-1 text-[11px] font-medium uppercase tracking-wider transition",
                days === d
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.06] px-4 py-3 text-[12.5px] text-rose-300">
          Erro carregando: {err}
        </div>
      )}

      {loading && !data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted/40" />
          ))}
        </div>
      )}

      {data && (
        <>
          {/* KPIs principais */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi
              icon={Activity}
              label="Queries"
              value={fmtNum(data.totals.queries)}
              hint={`em ${data.range.days}d`}
            />
            <Kpi
              icon={Clock}
              label="Latência p95"
              value={fmtMs(data.latency_ms.p95)}
              hint={`p50 ${fmtMs(data.latency_ms.p50)}`}
            />
            <Kpi
              icon={ThumbsUp}
              label="Feedback"
              value={`${data.totals.thumbs_up}/${data.totals.thumbs_down}`}
              hint="up / down"
            />
            <Kpi
              icon={Wrench}
              label="Tools/query"
              value={
                data.totals.queries > 0
                  ? (data.tools.reduce((a, t) => a + t.count, 0) / data.totals.queries).toFixed(1)
                  : "0"
              }
              hint={`${data.tools.length} tipos`}
            />
          </div>

          {/* Custo (tokens) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Tokens in (médio)" value={fmtNum(data.tokens.avg_in)} hint="por query" />
            <Kpi label="Tokens out (médio)" value={fmtNum(data.tokens.avg_out)} hint="por query" />
            <Kpi
              label="Tokens in totais"
              value={fmtNum(data.tokens.total_in)}
              hint={`em ${data.range.days}d`}
            />
            <Kpi
              label="Tokens out totais"
              value={fmtNum(data.tokens.total_out)}
              hint={`em ${data.range.days}d`}
            />
          </div>

          {/* Volume por dia (sparkbars) */}
          <Panel title="Volume por dia">
            {data.series.length === 0 ? (
              <p className="text-[12px] text-muted-foreground">Sem dados.</p>
            ) : (
              <div className="flex items-end gap-1.5">
                {data.series.map((s) => {
                  const max = Math.max(...data.series.map((x) => x.count), 1)
                  const h = Math.max(8, (s.count / max) * 120)
                  return (
                    <div
                      key={s.date}
                      className="flex flex-1 flex-col items-center gap-1"
                      title={`${s.date}: ${s.count}`}
                    >
                      <div
                        className="w-full rounded-t bg-gradient-to-t from-cyan-500/40 to-cyan-400/80"
                        style={{ height: `${h}px` }}
                      />
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {s.date.slice(5)}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </Panel>

          {/* Tools */}
          <Panel title="Tools — uso, latência, falha">
            {data.tools.length === 0 ? (
              <p className="text-[12px] text-muted-foreground">Nenhuma tool foi chamada no período.</p>
            ) : (
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="border-b border-border/40 text-[10.5px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 text-left font-semibold">Tool</th>
                    <th className="py-2 text-right font-semibold">Uso</th>
                    <th className="py-2 text-right font-semibold">Falhas</th>
                    <th className="py-2 text-right font-semibold">% falha</th>
                    <th className="py-2 text-right font-semibold">avg ms</th>
                    <th className="py-2 text-right font-semibold">p95 ms</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tools.map((t) => (
                    <tr key={t.name} className="border-b border-border/20 last:border-0">
                      <td className="py-1.5 font-mono text-foreground/90">{t.name}</td>
                      <td className="py-1.5 text-right tabular-nums">{t.count}</td>
                      <td className="py-1.5 text-right tabular-nums">
                        {t.failures > 0 ? (
                          <span className="text-rose-400">{t.failures}</span>
                        ) : (
                          <span className="text-muted-foreground/60">0</span>
                        )}
                      </td>
                      <td
                        className={cn(
                          "py-1.5 text-right tabular-nums",
                          t.failure_rate > 0.1
                            ? "text-rose-400"
                            : t.failure_rate > 0
                              ? "text-amber-400"
                              : "text-muted-foreground/60"
                        )}
                      >
                        {fmtPct(t.failure_rate)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{fmtMs(t.avg_ms)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtMs(t.p95_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          {/* Modelos + Users */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Panel title="Modelos utilizados">
              {data.models.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">—</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.models.map((m) => (
                    <li
                      key={m.model}
                      className="flex items-baseline justify-between border-b border-border/20 py-1 last:border-0"
                    >
                      <span className="truncate font-mono text-[12px] text-foreground/85">
                        {m.model}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums">{m.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Top usuários">
              {data.top_users.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">—</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.top_users.map((u) => (
                    <li
                      key={u.user_id}
                      className="flex items-baseline justify-between border-b border-border/20 py-1 last:border-0"
                    >
                      <span className="truncate text-[12px] text-foreground/85">{u.user_id}</span>
                      <span className="font-mono text-[12px] tabular-nums">{u.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {/* Falhas recentes */}
          {data.recent_failures.length > 0 && (
            <Panel
              title={
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 text-amber-400" /> Falhas recentes em tools
                </span>
              }
            >
              <ul className="space-y-2.5">
                {data.recent_failures.map((f) => (
                  <li
                    key={f.id}
                    className="rounded-xl border border-border/30 bg-card/30 px-3 py-2"
                  >
                    <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
                      <span className="font-mono">{f.created_at.slice(0, 19).replace("T", " ")}</span>
                      <span className="truncate">{f.user_id}</span>
                    </div>
                    <div className="text-[12.5px] text-foreground/90 line-clamp-2">{f.question}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {f.failed_tools.map((ft, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 rounded-md bg-rose-500/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] text-rose-300 ring-1 ring-rose-500/20"
                          title={ft.error}
                        >
                          {ft.name}
                          {ft.error ? ` · ${ft.error.slice(0, 40)}` : ""}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </div>
  )
}

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon?: React.ElementType
  label: string
  value: string
  hint?: string
}) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card/40 px-4 py-3">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
        {Icon && <Icon className="size-3" />}
        {label}
      </div>
      <div className="mt-1 font-heading text-[22px] font-semibold tabular-nums text-foreground">
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[10.5px] text-muted-foreground/70">{hint}</div>}
    </div>
  )
}

function Panel({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border/60 bg-card/30 px-4 py-3.5">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground/80">
        {title}
      </h2>
      {children}
    </section>
  )
}
