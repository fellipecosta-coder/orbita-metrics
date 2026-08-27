"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { useDashboard } from "@/hooks/use-dashboard"
import { Button } from "@/components/ui/button"
import { PeriodSelector } from "@/components/comercial/period-selector"
import { SkeletonHub } from "@/components/ui/skeleton-block"
import { HubOrbita } from "@/components/comercial/hub-orbita"
import { PageHeader } from "@/components/layout/page-header"

// Abas do redesign CFO: Cockpit / Funil & Conversões / Equipe / Reuniões.
// Cockpit (HubOrbita) eager; as demais carregam sob demanda.
const ViewOperacional = dynamic(
  () => import("@/components/comercial/view-operacional").then((m) => ({ default: m.ViewOperacional })),
  { ssr: false, loading: () => <SkeletonHub /> }
)
const ViewTime = dynamic(
  () => import("@/components/comercial/view-time").then((m) => ({ default: m.ViewTime })),
  { ssr: false, loading: () => <SkeletonHub /> }
)
const ViewReunioes = dynamic(
  () => import("@/components/comercial/view-reunioes").then((m) => ({ default: m.ViewReunioes })),
  { ssr: false, loading: () => <SkeletonHub /> }
)

type View = "cockpit" | "funil" | "equipe" | "reunioes"

const LABELS: Record<View, string> = {
  cockpit: "Cockpit",
  funil: "Funil & Conversões",
  equipe: "Equipe",
  reunioes: "Reuniões",
}

export default function ComercialPage() {
  const { data, filters, loading, error, updateFilter } = useDashboard()
  const [view, setView] = useState<View>("cockpit")

  if (loading) return <SkeletonHub />

  if (error) {
    return (
      <div className="mx-auto mt-24 max-w-sm rounded-lg border border-border bg-secondary p-6 text-center">
        <p className="mb-3 text-sm text-signal-danger">{error}</p>
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          Tentar novamente
        </Button>
      </div>
    )
  }

  if (!data) return null

  return (
    <div className="page-lit">
      <div aria-hidden className="page-glow" />
      <div aria-hidden className="page-grid" />
      <div className="relative z-10">
      <PageHeader>
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-8 pt-4 pb-2">
          <a href="/hub" className="text-[12px] text-muted-foreground transition-colors duration-100 hover:text-foreground">
            Órbita
          </a>
          <span className="text-xs text-muted-foreground/30">/</span>
          <span className="text-[12px] font-semibold tracking-tight">Comercial</span>
          <span className="text-xs text-muted-foreground/30">/</span>
          <span className="text-[12px] text-muted-foreground">{LABELS[view]}</span>
          <div className="ml-auto">
            <PeriodSelector
              filters={filters}
              onFilter={updateFilter}
              periodLabel={data.period_label}
              lastUpdated={data.last_updated}
              vendas={data.kpis.volume_vendas}
              faturamento={data.kpis.faturamento}
              agendamentos={data.kpis.total_agendamentos}
            />
          </div>
        </div>

        <div className="mx-auto flex max-w-[1440px] gap-0.5 px-8 pb-3">
          {(["cockpit", "funil", "equipe", "reunioes"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`rounded px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] transition-colors duration-100 ${
                view === v
                  ? "bg-secondary font-semibold text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {LABELS[v]}
            </button>
          ))}
        </div>
      </PageHeader>

      <div className="mx-auto max-w-[1440px] px-8 py-6">
        {view === "cockpit" && (
          <HubOrbita data={data} onNavigate={setView} year={filters.year} month={filters.month} />
        )}
        {view === "funil" && <ViewOperacional data={data} />}
        {view === "equipe" && <ViewTime data={data} year={filters.year} month={filters.month} />}
        {view === "reunioes" && <ViewReunioes year={filters.year} month={filters.month} />}
      </div>
      </div>
    </div>
  )
}
