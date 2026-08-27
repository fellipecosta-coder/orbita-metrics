"use client"

import { useDashboard } from "@/hooks/use-dashboard"
import { ViewExecutive } from "@/components/comercial/view-executive"
import { PeriodSelector } from "@/components/comercial/period-selector"
import { SkeletonHub } from "@/components/ui/skeleton-block"
import { Button } from "@/components/ui/button"
import Link from "next/link"

export default function ExecutivaPage() {
  const { data, filters, loading, error, updateFilter } = useDashboard()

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
    <main className="view-enter mx-auto max-w-[1440px] px-8 py-6">
      <div className="mb-5 flex items-center gap-3">
        <Link href="/comercial" className="text-[12px] text-muted-foreground hover:text-foreground transition-colors">
          Comercial
        </Link>
        <span className="text-xs text-muted-foreground/30">/</span>
        <span className="text-[12px] font-semibold tracking-tight">Executiva</span>
        <div className="ml-auto">
          <PeriodSelector
            filters={filters}
            onFilter={updateFilter}
            periodLabel={data.period_label}
            lastUpdated={data.last_updated}
            vendas={data.kpis.volume_vendas}
          />
        </div>
      </div>
      <ViewExecutive data={data} year={filters.year} month={filters.month} />
    </main>
  )
}
