"use client"

import { ReportHeader } from "./report-header"
import { KpiGrid, AlertList, CloserTable, ReportSection, DeltaChip } from "./report-primitives"
import type { WeeklyData, ReportScope, PeriodItem } from "./types"

interface Props {
  data: WeeklyData
  period: PeriodItem | undefined
  scope: ReportScope
}

function fmtK(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}

// Linha de stats no estilo "divide-x" do funil.
function StatRow({ cells }: { cells: [string, string, string][] }) {
  return (
    <div className="rounded-2xl border border-white/[0.07]" style={{ background: "rgba(255,255,255,.022)" }}>
      <div className="flex divide-x divide-white/[0.07]">
        {cells.map(([l, v, s]) => (
          <div key={l} className="flex-1 p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{l}</p>
            <p className="mt-1.5 text-[18px] font-bold tabular-nums text-zinc-100">{v}</p>
            <p className="mt-0.5 text-[10.5px] text-zinc-600">{s}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function WeeklyReport({ data, period, scope }: Props) {
  if (!data) return (
    <div className="flex flex-col items-center gap-3 py-16 text-zinc-600">
      <p className="text-[13px]">Selecione um período para visualizar o relatório.</p>
    </div>
  )

  const g = data.geral
  const cs = data.cs
  const mkt = data.marketing
  const ev = data.eventos

  return (
    <div className="text-[13px]">
      <ReportHeader
        title="Relatório Semanal"
        range={data.periodo ? `${data.periodo.start} → ${data.periodo.end}` : (period?.range ?? "—")}
        type="Semanal"
        scope={scope}
      />

      <ReportSection number={1} title="KPIs da semana">
        <KpiGrid items={data.kpis} />
      </ReportSection>

      {g && (
        <ReportSection number={2} title="Faturamento geral (consolidado)">
          <div className="mb-3 flex items-baseline gap-3">
            <span className="text-[28px] font-extrabold tabular-nums text-zinc-50">{fmtK(g.faturamento)}</span>
            <DeltaChip v={g.delta_pct} />
            <span className="text-[11px] text-zinc-600">vs. semana anterior</span>
          </div>
          <StatRow cells={[
            ["Novas (Comercial)", fmtK(g.nova), `${g.faturamento > 0 ? Math.round((g.nova / g.faturamento) * 100) : 0}%`],
            ["Renovações (CS)", fmtK(g.renovacao), `${g.faturamento > 0 ? Math.round((g.renovacao / g.faturamento) * 100) : 0}%`],
            ["Ascensões (CS)", fmtK(g.ascensao), `${g.faturamento > 0 ? Math.round((g.ascensao / g.faturamento) * 100) : 0}%`],
          ]} />
        </ReportSection>
      )}

      <ReportSection number={3} title="Funil da semana">
        <StatRow cells={[
          ["Leads", data.leads.toLocaleString("pt-BR"), ""],
          ["MQL", data.mql.toLocaleString("pt-BR"), `${Math.round((data.mql / (data.leads || 1)) * 100)}% dos leads`],
          ["Show rate", data.show_rate ? `${data.show_rate}%` : "—", "compareceu/agendado"],
          ["Conv. total", data.funil_conv, "lead → venda"],
        ]} />
      </ReportSection>

      <ReportSection number={4} title="Performance comercial (closers)">
        <div className="rounded-2xl border border-white/[0.07] px-2 py-1" style={{ background: "rgba(255,255,255,.022)" }}>
          <CloserTable closers={data.closers} compact />
        </div>
      </ReportSection>

      {cs && (cs.renovacoes_n + cs.ascensoes_n > 0) && (
        <ReportSection number={5} title="Customer Success (renovações & ascensões)">
          <StatRow cells={[
            ["Renovações", `${cs.renovacoes_n}`, fmtK(cs.renovacoes_v)],
            ["Ascensões", `${cs.ascensoes_n}`, fmtK(cs.ascensoes_v)],
            ["Receita CS", fmtK(cs.renovacoes_v + cs.ascensoes_v), "renov + asc"],
          ]} />
          {cs.closers.length > 0 && (
            <div className="mt-3 rounded-2xl border border-white/[0.07] px-2 py-1" style={{ background: "rgba(255,255,255,.022)" }}>
              <CloserTable closers={cs.closers} compact />
            </div>
          )}
        </ReportSection>
      )}

      {mkt && (
        <ReportSection number={6} title="Marketing (tráfego pago)">
          <StatRow cells={[
            ["Investimento", fmtK(mkt.spend), "na semana"],
            ["Leads pagos", mkt.leads_pagos.toLocaleString("pt-BR"), "de tráfego"],
            ["CPL", mkt.cpl > 0 ? fmtK(mkt.cpl) : "—", "custo por lead"],
            ["MQL", mkt.mql.toLocaleString("pt-BR"), "qualificados"],
          ]} />
        </ReportSection>
      )}

      {ev && (ev.receita_ytd > 0) && (
        <ReportSection number={7} title="Eventos (YTD)">
          <div className="mb-2 inline-flex items-center gap-1 rounded-full border border-amber-500/20 bg-amber-500/[0.06] px-2 py-0.5 text-[10px] font-medium text-amber-400/90">
            Órbita Eventos · fonte secundária
          </div>
          <StatRow cells={[
            ["Receita YTD", fmtK(ev.receita_ytd), "ingressos B2C"],
            ["Eventos YTD", `${ev.ingressos_ytd}`, "realizados"],
            ["Último", ev.ultimo, "registro"],
          ]} />
        </ReportSection>
      )}

      <ReportSection number={8} title="Alertas & destaques">
        <AlertList items={data.alertas} />
      </ReportSection>

      <ReportSection number={9} title="Próximas ações">
        <div className="rounded-2xl border border-white/[0.07] px-4 py-2" style={{ background: "rgba(255,255,255,.022)" }}>
          {data.proximas.map((a, i) => (
            <div key={i} className="flex gap-2.5 border-b border-white/[0.04] py-2 last:border-0">
              <span className="mt-0.5 text-[11px] text-zinc-600">→</span>
              <span className="text-[12.5px] text-zinc-300">{a}</span>
            </div>
          ))}
        </div>
      </ReportSection>
    </div>
  )
}
