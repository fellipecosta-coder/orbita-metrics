"use client"

import { useDashboard } from "@/hooks/use-dashboard"
import { ViewPipeline } from "@/components/comercial/view-pipeline"
import { SkeletonHub } from "@/components/ui/skeleton-block"
import { SourceBadge } from "@/components/ui/source-badge"
import Link from "next/link"

export default function PipelinePage() {
  const { filters, loading } = useDashboard()

  if (loading) return <SkeletonHub />

  return (
    <main className="view-enter mx-auto max-w-[1440px] px-8 py-6">
      <div className="mb-5 flex items-center gap-3">
        <Link href="/comercial" className="text-[12px] text-muted-foreground hover:text-foreground transition-colors">
          Comercial
        </Link>
        <span className="text-xs text-muted-foreground/30">/</span>
        <span className="text-[12px] font-semibold tracking-tight">Pipeline</span>
        <SourceBadge source="zoho" />
      </div>
      <ViewPipeline year={filters.year} month={filters.month} />
    </main>
  )
}
