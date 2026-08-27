"use client"

import { ReportHeader } from "./report-header"
import { KpiGrid, AlertList, CloserTable, FunnelList, ReportSection } from "./report-primitives"
import type { MonthlyComercialData, PeriodItem } from "./types"

interface Props {
  data: MonthlyComercialData
  period: PeriodItem | undefined
}

export function MonthlyComercialReport({ data, period }: Props) {
  if (!data) return null
  return (
    <div className="text-[13px]">
      <ReportHeader title="Relatório Mensal · Comercial" range={period?.range ?? "—"} type="Mensal" scope="Comercial" />

      <ReportSection number={1} title="KPIs de novos clientes">
        <KpiGrid items={data.kpis} />
      </ReportSection>

      <ReportSection number={2} title="Funil & time">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Funil de vendas</p>
            <div className="rounded-2xl border border-white/[0.07] px-4 py-3" style={{ background: "rgba(255,255,255,.022)" }}>
              <FunnelList steps={data.funil} />
            </div>
          </div>
          <div>
            <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Performance do time</p>
            <div className="rounded-2xl border border-white/[0.07] px-2 py-1" style={{ background: "rgba(255,255,255,.022)" }}>
              <CloserTable closers={data.closers} compact />
            </div>
          </div>
        </div>
      </ReportSection>

      <ReportSection number={3} title="Alertas & destaques">
        <AlertList items={data.alertas} />
      </ReportSection>

      <ReportSection number={4} title="Recomendações">
        <div className="rounded-2xl border border-white/[0.07] px-4 py-2" style={{ background: "rgba(255,255,255,.022)" }}>
          {data.recomendacoes.map((r, i) => (
            <div key={i} className="flex gap-2.5 border-b border-white/[0.04] py-2.5 last:border-0">
              <span className="mt-0.5 shrink-0 text-[11px] text-zinc-600">{i + 1}.</span>
              <span className="text-[12.5px] text-zinc-300">{r}</span>
            </div>
          ))}
        </div>
      </ReportSection>
    </div>
  )
}
