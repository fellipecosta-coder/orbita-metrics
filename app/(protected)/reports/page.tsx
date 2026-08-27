"use client"

// Reports — relatório semanal (geral) e mensal.
// Semanal: dados REAIS via /api/reports/weekly (agregador geral, Seg–Sex).
// Mensal: /api/comercial_summary (mantido). Layout 3 colunas.

import { useState, useEffect, useMemo } from "react"
import { FileBarChart2 } from "lucide-react"
import { PeriodSidebar } from "@/components/reports/period-sidebar"
import { SendPanel } from "@/components/reports/send-panel"
import { WeeklyReport } from "@/components/reports/weekly-report"
import { MonthlyReport } from "@/components/reports/monthly-report"
import { MonthlyComercialReport } from "@/components/reports/monthly-comercial-report"
import type {
  ReportType, ReportScope, PeriodItem,
  WeeklyData, MonthlyData, MonthlyComercialData,
  ReportKpi, ReportCloser,
} from "@/components/reports/types"
import type { ComercialSummary } from "@/lib/types"

// Semanas reais — o agregador suporta "atual" (this) e "anterior" (last).
const WEEKS: PeriodItem[] = [
  { id: "w-latest", label: "Semana atual", range: "Seg–Sex desta semana", status: "rascunho" },
  { id: "w-prev1", label: "Semana anterior", range: "Seg–Sex da semana passada", status: "enviado" },
]
const MONTHS: PeriodItem[] = [
  { id: "m-latest", label: "Mês atual", range: "Mês corrente (MTD)", status: "rascunho" },
  { id: "m-prev1", label: "Mês anterior", range: "Mês passado", status: "enviado" },
]

function fmtK(v: number) {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}

export default function ReportsPage() {
  const [type, setType] = useState<ReportType>("Semanal")
  const [scope, setScope] = useState<ReportScope>("Global")
  const [selectedId, setSelectedId] = useState<string>("w-latest")
  const [sent, setSent] = useState(false)
  const [weekData, setWeekData] = useState<WeeklyData | null>(null)
  const [comercial, setComercial] = useState<ComercialSummary | null>(null)

  // Semanal: agregador real (geral), keyed na semana selecionada.
  const weekParam = selectedId === "w-latest" ? "this" : "last"
  useEffect(() => {
    if (type !== "Semanal") return
    fetch(`/api/reports/weekly?week=${weekParam}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !d.error) setWeekData(d as WeeklyData) })
      .catch(() => {})
  }, [type, weekParam])

  // Mensal: comercial_summary (mantido).
  useEffect(() => {
    if (type !== "Mensal") return
    fetch("/api/comercial_summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !d.error) setComercial(d) })
      .catch(() => {})
  }, [type])

  const period = useMemo(
    () => (type === "Semanal" ? WEEKS : MONTHS).find((p) => p.id === selectedId),
    [type, selectedId],
  )

  // ── Mensal (comercial_summary) — sem closers individuais nesse endpoint ──
  const monthKpis: ReportKpi[] = comercial ? [
    { l: "Faturamento", v: fmtK(comercial.faturamento), delta: null, sub: "no mês", ok: true },
    { l: "Vendas novas", v: String(comercial.volume_vendas), delta: null, sub: "operações", ok: true },
    { l: "Agendamentos", v: String(comercial.total_agendamentos), delta: null, sub: "total", ok: true },
    { l: "Ticket médio", v: comercial.volume_vendas > 0 ? fmtK(Math.round(comercial.faturamento / comercial.volume_vendas)) : "—", delta: null, sub: "por venda", ok: true },
  ] : [{ l: "Faturamento", v: "—", delta: null, sub: "aguardando dados", ok: false }]
  const monthClosers: ReportCloser[] = []

  const monthData: MonthlyData = {
    kpis: monthKpis, closers: monthClosers,
    alertas: [{ color: "#a5b4fc", text: "Relatório mensal usa o resumo comercial; detalhe por closer no relatório semanal." }],
    recomendacoes: [
      "Focar em closers abaixo do ritmo — 1:1 esta semana.",
      "Acompanhar propostas quentes paradas há +48h.",
    ],
  }
  const monthComercialData: MonthlyComercialData = {
    kpis: monthKpis, closers: monthClosers,
    funil: [
      { label: "Leads", value: comercial?.total_leads ?? 0 },
      { label: "Agendamentos", value: comercial?.total_agendamentos ?? 0, conv: comercial && comercial.total_leads > 0 ? `${((comercial.total_agendamentos / comercial.total_leads) * 100).toFixed(1)}%` : "—" },
      { label: "Vendas", value: comercial?.volume_vendas ?? 0, conv: comercial && comercial.total_agendamentos > 0 ? `${((comercial.volume_vendas / comercial.total_agendamentos) * 100).toFixed(1)}%` : "—" },
    ],
    alertas: monthData.alertas, recomendacoes: monthData.recomendacoes,
  }

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "#08080a" }}>
      <PeriodSidebar
        type={type} setType={setType}
        scope={scope} setScope={setScope}
        selectedId={selectedId}
        setSelectedId={(id) => { setSelectedId(id); setSent(false) }}
        weeks={WEEKS}
        months={MONTHS}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        <div
          className="flex h-[52px] shrink-0 items-center justify-between border-b border-white/[0.07] px-6"
          style={{ background: "rgba(8,8,10,.75)", backdropFilter: "blur(14px)" }}
        >
          <div className="flex items-center gap-2.5 text-[12.5px]">
            <FileBarChart2 className="h-4 w-4 text-indigo-400" />
            <span className="text-zinc-500">Reports</span>
            <span className="text-zinc-700">/</span>
            <span className="font-semibold text-zinc-300">{period?.label ?? "—"}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.02] px-3 py-1 text-[11px] text-zinc-400">
            <FileBarChart2 className="h-3 w-3 text-zinc-500" />
            Relatório {type} · {scope}
          </div>
        </div>

        <div id="report-print-area" className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[820px] px-7 py-7">
            {type === "Semanal" ? (
              weekData ? (
                <WeeklyReport data={weekData} period={period} scope={scope} />
              ) : (
                <div className="py-16 text-center text-[13px] text-zinc-600">Carregando dados reais da semana…</div>
              )
            ) : scope === "Comercial" ? (
              <MonthlyComercialReport data={monthComercialData} period={period} />
            ) : (
              <MonthlyReport data={monthData} period={period} scope={scope} />
            )}
          </div>
        </div>
      </div>

      <SendPanel
        period={period}
        type={type}
        scope={scope}
        weekParam={weekParam}
        onSent={() => setSent(true)}
        sent={sent}
      />
    </div>
  )
}
