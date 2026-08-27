"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { RefreshCw } from "lucide-react"
import { apiPyGet } from "@/lib/api-py"
import { PageHeader } from "@/components/layout/page-header"
import { SkeletonHub } from "@/components/ui/skeleton-block"
import { fmtDateShort } from "@/lib/format"
import { ViewPerformance } from "@/components/marketing/view-performance"
import { fmtBRLcompact, fmtNum, type MarketingData } from "@/components/marketing/shared"
import { PeriodPicker, PERIOD_PRESETS } from "@/components/ui/period-picker"
import type { PeriodKey } from "@/lib/metrics/types"

const ViewCampanhas = dynamic(
  () => import("@/components/marketing/view-campanhas").then((m) => ({ default: m.ViewCampanhas })),
  { ssr: false, loading: () => <SkeletonHub /> }
)
const ViewInteligencia = dynamic(
  () => import("@/components/marketing/view-inteligencia").then((m) => ({ default: m.ViewInteligencia })),
  { ssr: false, loading: () => <SkeletonHub /> }
)
const ViewSegmentos = dynamic(
  () => import("@/components/marketing/view-segmentos").then((m) => ({ default: m.ViewSegmentos })),
  { ssr: false, loading: () => <SkeletonHub /> }
)

type Tab = "performance" | "campanhas" | "inteligencia" | "segmentos"
const LABELS: Record<Tab, string> = {
  performance: "Performance",
  campanhas: "Campanhas",
  inteligencia: "Inteligência",
  segmentos: "Segmentos",
}

export default function MarketingPage() {
  const [periodo, setPeriodo] = useState<PeriodKey>("this_month")
  const [tab, setTab] = useState<Tab>("performance")
  const [data, setData] = useState<MarketingData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      let j: MarketingData
      try {
        j = await apiPyGet<MarketingData>(`/marketing?periodo=${periodo}`)
      } catch {
        const r = await fetch(`/api/marketing?periodo=${periodo}`)
        j = await r.json()
        if (!r.ok) throw new Error((j as unknown as { error?: string }).error || "erro")
      }
      setData(j)
    } catch (e) {
      setError(e instanceof Error ? e.message : "erro")
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [periodo]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page-lit">
      <div aria-hidden className="page-glow" />
      <div aria-hidden className="page-grid" />
      <div className="relative z-10">
      <PageHeader>
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-8 pt-4 pb-2">
          <a href="/hub" className="text-[12px] text-zinc-500 transition-colors hover:text-zinc-200">
            Órbita
          </a>
          <span className="text-xs text-zinc-700">/</span>
          <span className="text-[12px] font-semibold tracking-tight text-zinc-200">Marketing</span>
          <span className="text-xs text-zinc-700">/</span>
          <span className="text-[12px] text-zinc-500">{LABELS[tab]}</span>

          <div className="ml-auto flex items-center gap-3">
            {data && (
              <div className="mr-1 hidden items-center gap-4 md:flex">
                <MiniKpi value={fmtBRLcompact(data.kpis.spend)} label="Investimento" />
                <MiniKpi value={fmtNum(data.kpis.leads_total)} label="Leads" />
                <MiniKpi
                  value={data.kpis.roas !== null ? `${data.kpis.roas.toFixed(1).replace(".", ",")}x` : "—"}
                  label="ROAS"
                />
                <div className="mx-1 h-8 w-px bg-white/[0.08]" />
              </div>
            )}
            <PeriodPicker
              value={periodo}
              onChange={setPeriodo}
              allow={PERIOD_PRESETS.analytics}
            />
            <button
              onClick={load}
              disabled={loading}
              className="rounded p-1.5 text-zinc-600 transition-colors hover:bg-white/[0.04] hover:text-zinc-300 disabled:opacity-50"
              title="Recarregar"
              aria-label="Recarregar"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-[1440px] gap-0.5 px-8 pb-3">
          {(Object.keys(LABELS) as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] transition-colors ${
                tab === t ? "bg-white/[0.06] font-semibold text-zinc-100" : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              {LABELS[t]}
            </button>
          ))}
        </div>
      </PageHeader>

      <div className="mx-auto max-w-[1440px] px-8 py-6">
        {data && (
          <p className="mb-5 text-[11.5px] tabular-nums text-zinc-600">
            <span className="text-zinc-500">
              {fmtDateShort(data.period.start)} → {fmtDateShort(data.period.end)}
            </span>
            {" · "}performance de campanhas, origem dos leads e inteligência estratégica.
          </p>
        )}

        {error && (
          <div className="mb-6 rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-[12px] text-rose-300">
            Erro: {error}
          </div>
        )}

        {loading && !data && <SkeletonHub />}

        {data && (
          <>
            {tab === "performance" && <ViewPerformance data={data} />}
            {tab === "campanhas" && <ViewCampanhas data={data} />}
            {tab === "inteligencia" && <ViewInteligencia data={data} />}
            {tab === "segmentos" && <ViewSegmentos data={data} />}
          </>
        )}
      </div>
      </div>
    </div>
  )
}

function MiniKpi({ value, label }: { value: string; label: string }) {
  return (
    <div className="text-right">
      <p className="text-sm font-bold tabular-nums text-zinc-100">{value}</p>
      <p className="text-[9px] uppercase tracking-wide text-zinc-500">{label}</p>
    </div>
  )
}
