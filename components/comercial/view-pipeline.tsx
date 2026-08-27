"use client"

/**
 * Pipeline Zoho CRM — visao completa dos estagios
 * Monocromatico. Cor apenas como sinal.
 */

import { usePipeline } from "@/hooks/use-pipeline"
import { fmt, fmtNum } from "@/lib/format"

function SL({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-medium mb-4">{children}</p>
}

function signal(pct: number) {
  if (pct >= 80) return "#22c55e"
  if (pct >= 50) return "#f59e0b"
  return "#ef4444"
}

export function ViewPipeline({ year, month }: { year: number; month: number }) {
  const { overview, opportunities, leadStatus, loading, error } = usePipeline(year, month)

  if (loading) return (
    <div className="space-y-4">
      {[1, 2, 3, 4].map(i => <div key={i} className="skeleton h-32 rounded-lg" />)}
    </div>
  )

  if (!overview && !opportunities && !leadStatus) return (
    <div className="card-refined p-8 text-center space-y-2">
      <p className="text-zinc-400 text-sm font-medium">{error || "Sem dados do Zoho CRM para o período."}</p>
      <p className="text-[10px] text-zinc-600">
        Zoho é uma <strong className="text-zinc-400">fonte secundária</strong> — dados de vendas e agendamentos
        vêm de Slack e Sheets. Esta view depende de tokens OAuth do Zoho que podem ter expirado.
      </p>
    </div>
  )

  const now = new Date()

  // Badge de fonte secundária — aparece sempre que há dados do Zoho
  const SecondaryBadge = () => (
    <div className="flex items-center gap-1.5 rounded px-2 py-1 text-[9px] font-semibold uppercase tracking-wider"
      style={{ background: "rgba(250,204,21,0.08)", border: "1px solid rgba(250,204,21,0.2)", color: "#ca8a04" }}>
      Fonte Secundária · Zoho CRM
    </div>
  )

  return (
    <div className="space-y-6 view-enter">

      {/* Badge de fonte secundária */}
      <div className="flex justify-end">
        <SecondaryBadge />
      </div>

      {/* ── HEADER: Resumo ── */}
      {overview && (
        <div className="card-refined p-5">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
            <div>
              <p className="text-[8px] uppercase tracking-[0.15em] text-zinc-600">Total Deals</p>
              <p className="text-2xl font-bold font-heading tabular-nums">{overview.total_deals}</p>
              <p className="text-[9px] text-zinc-600">{overview.period}</p>
            </div>
            <div>
              <p className="text-[8px] uppercase tracking-[0.15em] text-zinc-600">Comparecimento</p>
              <p className="text-2xl font-bold font-heading tabular-nums"
                style={{ color: signal(overview.sessions.taxa_comparecimento) }}>
                {overview.sessions.taxa_comparecimento}%
              </p>
              <p className="text-[9px] text-zinc-600">{overview.sessions.compareceu} de {overview.sessions.compareceu + overview.sessions.nao_compareceu}</p>
            </div>
            <div>
              <p className="text-[8px] uppercase tracking-[0.15em] text-zinc-600">Faturamento Ganho</p>
              <p className="text-2xl font-bold font-heading tabular-nums">{fmt(overview.faturamento_ganho)}</p>
            </div>
            <div>
              <p className="text-[8px] uppercase tracking-[0.15em] text-zinc-600">Pipeline Aberto</p>
              <p className="text-2xl font-bold font-heading tabular-nums">{fmt(opportunities?.total_pipeline_value || 0)}</p>
              <p className="text-[9px] text-zinc-600">{opportunities?.count || 0} negociacoes</p>
            </div>
            <div>
              <p className="text-[8px] uppercase tracking-[0.15em] text-zinc-600">Aguardando</p>
              <p className="text-2xl font-bold font-heading tabular-nums">{leadStatus?.total_waiting || 0}</p>
              <p className="text-[9px] text-zinc-600">{leadStatus?.stale_count || 0} estagnados (&gt;48h)</p>
            </div>
          </div>
        </div>
      )}

      {/* ── FUNIL: Estagios do mes ── */}
      {overview && overview.stages.length > 0 && (
        <div className="card-refined p-5">
          <SL>Funil — Estagios do Mes (por Data de Entrada)</SL>
          <div className="space-y-1.5">
            {overview.stages.map((s, i) => {
              const max = overview.stages[0]?.count || 1
              const width = Math.max((s.count / max) * 100, 4)
              return (
                <div key={s.stage} className="flex items-center gap-3">
                  <span className="w-36 text-[10px] text-zinc-400 truncate">{s.stage}</span>
                  <div className="flex-1 h-6 rounded bg-zinc-800/30">
                    <div className="h-full rounded flex items-center px-3 transition-all duration-700"
                      style={{ width: `${width}%`, background: "rgba(255,255,255,0.05)" }}>
                      <span className="text-[10px] font-semibold tabular-nums">{s.count}</span>
                    </div>
                  </div>
                  <span className="text-[9px] text-zinc-600 tabular-nums w-10 text-right">{s.pct}%</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── OPORTUNIDADES EM ABERTO + LEADS AGUARDANDO ── */}
      <div className="grid md:grid-cols-2 gap-4">

        {/* Oportunidades */}
        {opportunities && opportunities.deals.length > 0 && (
          <div className="card-refined p-5">
            <div className="flex items-center justify-between mb-4">
              <SL>Oportunidades em Negociacao</SL>
              <span className="text-[10px] tabular-nums text-zinc-500">
                media: {opportunities.avg_days_in_negotiation}d no estagio
              </span>
            </div>
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              {opportunities.deals.slice(0, 20).map(d => (
                <div key={d.id} className="flex items-center justify-between py-1.5 border-b border-zinc-800/30 last:border-0">
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-medium truncate">{d.deal_name}</p>
                    <p className="text-[9px] text-zinc-600">{d.closer} · {d.sdr || "—"} · {d.days_in_stage}d</p>
                  </div>
                  <span className="text-[11px] font-semibold tabular-nums ml-3">{fmt(d.amount)}</span>
                </div>
              ))}
            </div>
            {opportunities.by_closer.length > 0 && (
              <div className="mt-4 pt-3 border-t border-zinc-800/40">
                <p className="text-[9px] text-zinc-600 mb-2">Por Closer</p>
                {opportunities.by_closer.map(c => (
                  <div key={c.name} className="flex items-center justify-between text-[10px] mb-1">
                    <span className="text-zinc-400">{c.name}</span>
                    <span className="tabular-nums">{c.count} deals · {fmt(c.total_amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Leads aguardando */}
        {leadStatus && leadStatus.queues.length > 0 && (
          <div className="card-refined p-5">
            <SL>Leads Aguardando Atendimento</SL>
            <div className="space-y-4">
              {leadStatus.queues.filter(q => q.count > 0).map(q => (
                <div key={q.stage}>
                  <div className="flex justify-between mb-1.5">
                    <span className="text-[11px] font-medium">{q.stage}</span>
                    <span className="text-[10px] tabular-nums text-zinc-500">
                      {q.count} leads · media {q.avg_days_waiting}d
                    </span>
                  </div>
                  <div className="h-[3px] bg-zinc-800/60 rounded-full overflow-hidden mb-2">
                    <div className="h-full rounded-full bg-zinc-400"
                      style={{ width: `${Math.min((q.count / (leadStatus.total_waiting || 1)) * 100, 100)}%` }} />
                  </div>
                  <div className="space-y-0.5">
                    {q.deals.slice(0, 5).map(d => (
                      <p key={d.id} className="text-[9px] text-zinc-600 flex justify-between">
                        <span className="truncate max-w-[200px]">{d.deal_name}</span>
                        <span className="tabular-nums">{d.sdr || "—"} · {d.days_in_stage}d</span>
                      </p>
                    ))}
                    {q.deals.length > 5 && (
                      <p className="text-[9px] text-zinc-700">+{q.deals.length - 5} mais</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── POR SDR + SCORE ── */}
      <div className="grid md:grid-cols-2 gap-4">

        {/* SDR breakdown */}
        {leadStatus && leadStatus.by_sdr.length > 0 && (
          <div className="card-refined p-5">
            <SL>Fila por SDR</SL>
            <div className="space-y-2">
              {leadStatus.by_sdr.map(s => (
                <div key={s.name} className="flex items-center gap-3 py-1.5 border-b border-zinc-800/30 last:border-0">
                  <span className="text-[11px] font-medium w-28 truncate">{s.name}</span>
                  <div className="flex-1 grid grid-cols-4 gap-1 text-center">
                    <div>
                      <p className="text-[10px] font-semibold tabular-nums">{s.novo_deal}</p>
                      <p className="text-[7px] text-zinc-600">Novo</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold tabular-nums">{s.pre_qual}</p>
                      <p className="text-[7px] text-zinc-600">Pre Qual</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold tabular-nums">{s.abordagem}</p>
                      <p className="text-[7px] text-zinc-600">Abord.</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold tabular-nums">{s.conexao}</p>
                      <p className="text-[7px] text-zinc-600">Conexao</p>
                    </div>
                  </div>
                  <span className="text-[10px] tabular-nums text-zinc-500 w-8 text-right">{s.total}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Score + by closer pipeline */}
        <div className="space-y-4">
          {overview && overview.score_distribution.length > 0 && (
            <div className="card-refined p-5">
              <SL>Score Lead MKT — Distribuicao</SL>
              <div className="space-y-2">
                {overview.score_distribution.slice(0, 8).map(s => (
                  <div key={s.score}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[10px] text-zinc-400">{s.score}</span>
                      <span className="text-[10px] tabular-nums text-zinc-500">{s.count} ({s.pct}%)</span>
                    </div>
                    <div className="h-[3px] bg-zinc-800/40 rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-zinc-500" style={{ width: `${s.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {overview && overview.by_closer.length > 0 && (
            <div className="card-refined p-5">
              <SL>Pipeline por Closer</SL>
              <div className="space-y-1.5">
                {overview.by_closer.slice(0, 6).map(c => (
                  <div key={c.name} className="flex items-center justify-between text-[10px]">
                    <span className="text-zinc-400 truncate max-w-[140px]">{c.name}</span>
                    <span className="tabular-nums">{c.count} deals</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── REUNIOES PROXIMAS ── */}
      {overview && overview.sessions.upcoming.length > 0 && (
        <div className="card-refined p-5">
          <SL>Reunioes Agendadas — Proximas</SL>
          <div className="space-y-1.5">
            {overview.sessions.upcoming.map((u, i) => (
              <div key={i} className="flex items-center justify-between py-1 border-b border-zinc-800/30 last:border-0">
                <span className="text-[11px] truncate max-w-[250px]">{u.deal_name}</span>
                <div className="flex gap-4 text-[10px] tabular-nums text-zinc-500">
                  <span>{u.closer}</span>
                  <span>{u.sdr || "—"}</span>
                  <span className="font-medium text-foreground">{u.hora_reuniao?.slice(0, 16).replace("T", " ") || "—"}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── STALE LEADS ── */}
      {leadStatus && leadStatus.stale_leads.length > 0 && (
        <div className="card-refined p-5 border-l-2 border-signal-danger/30">
          <SL>Leads Estagnados (&gt;48h sem movimentacao)</SL>
          <div className="space-y-1">
            {leadStatus.stale_leads.slice(0, 15).map(d => (
              <div key={d.id} className="flex items-center justify-between text-[10px] py-0.5">
                <span className="truncate max-w-[200px]">{d.deal_name}</span>
                <div className="flex gap-3 tabular-nums text-zinc-500">
                  <span>{d.stage}</span>
                  <span>{d.sdr || "—"}</span>
                  <span style={{ color: d.days_in_stage > 5 ? "#ef4444" : "#f59e0b" }}>{d.days_in_stage}d</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[9px] text-zinc-700 text-center pb-4">
        Zoho CRM · {overview?.last_updated || leadStatus?.last_updated || ""}
      </p>
    </div>
  )
}
