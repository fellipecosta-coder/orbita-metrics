"use client"

import { ReportHeader } from "./report-header"
import { KpiGrid, AlertList, CloserTable, ReportSection, SL } from "./report-primitives"
import type { MonthlyData, ReportScope, PeriodItem } from "./types"

function fmtK(v: number) {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}

interface Props {
  data: MonthlyData
  period: PeriodItem | undefined
  scope: ReportScope
}

export function MonthlyReport({ data, period, scope }: Props) {
  if (!data) return null

  return (
    <div className="text-[13px]">
      <ReportHeader title="Relatório Mensal" range={period?.range ?? "—"} type="Mensal" scope={scope} />

      <ReportSection number={1} title="KPIs do mês">
        <KpiGrid items={data.kpis} />
      </ReportSection>

      <ReportSection number={2} title="Closers & MRR">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <SL className="mb-3">Ranking de closers</SL>
            <div className="rounded-2xl border border-white/[0.07] px-2 py-1" style={{ background: "rgba(255,255,255,.022)" }}>
              <CloserTable closers={data.closers} compact />
            </div>
          </div>
          <div>
            {data.mrr ? (
              <>
                <SL className="mb-3">MRR · movimento do mês</SL>
                <div className="rounded-2xl border border-white/[0.07] px-4 py-2" style={{ background: "rgba(255,255,255,.022)" }}>
                  {[
                    ["New MRR", data.mrr.new, "#22c55e", true],
                    ["Expansion MRR", data.mrr.expansion, "#0ea5e9", true],
                    ["Churn MRR", -data.mrr.churn, "#ef4444", true],
                    ["Contração", -data.mrr.contraction, "#f59e0b", true],
                    ["Variação líquida", data.mrr.net, "#22c55e", false],
                  ].map(([l, v, c, isMove]) => (
                    <div
                      key={l as string}
                      className="flex items-baseline justify-between border-b border-white/[0.04] py-2 last:border-0"
                    >
                      <span
                        className="text-[12px]"
                        style={{ color: isMove ? "#a1a1aa" : "#d4d4d8", fontWeight: isMove ? 400 : 600 }}
                      >
                        {l}
                      </span>
                      <span
                        className="font-mono text-[12px] font-semibold tabular-nums"
                        style={{ color: c as string }}
                      >
                        {(v as number) > 0 ? "+" : ""}{fmtK(v as number)}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-dashed border-white/[0.07] p-5 text-center text-[12px] text-zinc-600">
                MRR waterfall disponível após integração de subscription tracking.
              </div>
            )}
            {data.canais && (
              <>
                <SL className="mb-3 mt-4">Top canais · ROAS</SL>
                <div className="rounded-2xl border border-white/[0.07] px-2 py-1" style={{ background: "rgba(255,255,255,.022)" }}>
                  {data.canais.map((ch, i) => (
                    <div
                      key={ch.l}
                      className="flex items-center justify-between border-b border-white/[0.04] px-2 py-2 last:border-0"
                    >
                      <span className="text-[12px] text-zinc-300">{ch.l}</span>
                      <div className="flex gap-3.5">
                        <span className="font-mono text-[12px] tabular-nums text-zinc-400">{fmtK(ch.fat)}</span>
                        <span
                          className="w-10 text-right font-mono text-[12px] font-bold tabular-nums"
                          style={{ color: ch.ok ? "#22c55e" : "#f59e0b" }}
                        >
                          {ch.roas}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </ReportSection>

      <ReportSection number={3} title="Alertas & destaques">
        <AlertList items={data.alertas} />
      </ReportSection>

      <ReportSection number={4} title="Recomendações estratégicas">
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
