// Relatório Mensal · Comercial (funil-focused) — ref: model-reports.jsx MonthlyComercialReport.
// Variante do relatório mensal com foco em novos clientes + funil de vendas.

import { ReportHeader } from "./report-header"
import { ReportSection } from "./report-section"
import { KpiGrid } from "./kpi-grid"
import { CloserCard } from "./closer-card"
import { AlertList, type AlertItem } from "./alert-list"

interface FunnelStep {
  label: string
  value: number
  conv?: string
}

interface MonthlyComercialData {
  receita: number
  receita_delta_pct: number | null
  meta_pct: number
  volume_vendas: number
  ticket_medio: number
  funil: FunnelStep[]
  closers: Array<{
    name: string
    faturamento: number
    vendas: number
    pct_meta: number
    meta_fat: number
    diff_ritmo: number
    show_rate?: number
    conversao?: number
  }>
  alertas: AlertItem[]
  recomendacoes: string[]
}

function fmtBRL(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000)}k`
  return `R$ ${v.toFixed(0)}`
}
function fmtNum(v: number) {
  return v.toLocaleString("pt-BR")
}

export function MonthlyComercialReport({
  data,
  period,
}: {
  data: MonthlyComercialData | null
  period: { label: string; range: string }
}) {
  if (!data) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-[13px] text-zinc-500">Carregando dados comerciais…</p>
      </div>
    )
  }

  const kpis = [
    {
      label: "Receita nova",
      value: fmtBRL(data.receita),
      delta: data.receita_delta_pct !== null
        ? `${data.receita_delta_pct >= 0 ? "+" : ""}${(data.receita_delta_pct * 100).toFixed(1)}% vs mês ant.`
        : undefined,
      deltaPositive: (data.receita_delta_pct ?? 0) >= 0,
      accentColor: "#60a5fa",
    },
    {
      label: "Meta do mês",
      value: `${data.meta_pct}%`,
      deltaPositive: data.meta_pct >= 100,
      accentColor: data.meta_pct >= 100 ? "#22c55e" : data.meta_pct >= 80 ? "#f59e0b" : "#ef4444",
    },
    {
      label: "Novos clientes",
      value: String(data.volume_vendas),
      deltaPositive: true,
      accentColor: "#6366f1",
    },
    {
      label: "Ticket médio",
      value: fmtBRL(data.ticket_medio),
      deltaPositive: true,
      accentColor: "#0ea5e9",
    },
  ]

  const maxFunnel = data.funil[0]?.value ?? 1

  return (
    <div>
      <ReportHeader type="Mensal" scope="Comercial" title={period.label} range={period.range} />

      <ReportSection number={1} title="KPIs de novos clientes">
        <KpiGrid items={kpis} />
      </ReportSection>

      <ReportSection number={2} title="Funil de vendas & time">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Funil */}
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
            {data.funil.map((step, i) => {
              const w = Math.max((step.value / maxFunnel) * 100, 14)
              const isLast = i === data.funil.length - 1
              return (
                <div key={step.label}>
                  {step.conv && (
                    <div className="mb-1 text-center">
                      <span className="font-mono text-[9.5px] font-semibold text-zinc-500">↓ {step.conv}</span>
                    </div>
                  )}
                  <div className={`flex items-center gap-2.5 ${isLast ? "" : "mb-1"}`}>
                    <span className="w-[88px] shrink-0 text-right text-[11.5px] text-zinc-400">{step.label}</span>
                    <div className="h-[26px] flex-1 overflow-hidden rounded-[7px] bg-white/[0.03]">
                      <div
                        className="flex h-full items-center rounded-[7px] pl-2.5"
                        style={{ width: `${w}%`, background: isLast ? "rgba(34,197,94,.55)" : "rgba(255,255,255,.15)" }}
                      >
                        <span className="text-[11.5px] font-bold tabular-nums text-white/90">{fmtNum(step.value)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Time */}
          <div className="grid grid-cols-1 gap-3 content-start">
            {data.closers.slice(0, 4).map((c) => (
              <CloserCard key={c.name} {...c} />
            ))}
          </div>
        </div>
      </ReportSection>

      {data.alertas.length > 0 && (
        <ReportSection number={3} title="Alertas & destaques">
          <AlertList items={data.alertas} />
        </ReportSection>
      )}

      {data.recomendacoes.length > 0 && (
        <ReportSection number={4} title="Recomendações">
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-2">
            {data.recomendacoes.map((r, i) => (
              <div
                key={i}
                className="flex gap-2.5 py-2"
                style={{ borderBottom: i < data.recomendacoes.length - 1 ? "1px solid rgba(255,255,255,0.045)" : "none" }}
              >
                <span className="mt-0.5 shrink-0 text-[11px] text-zinc-600">{i + 1}.</span>
                <span className="text-[12.5px] text-zinc-300">{r}</span>
              </div>
            ))}
          </div>
        </ReportSection>
      )}
    </div>
  )
}

export type { MonthlyComercialData }
