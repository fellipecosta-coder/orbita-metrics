"use client"

import { useRef } from "react"
import { ResponsiveContainer, AreaChart, Area } from "recharts"
import { Skeleton } from "@/components/ui/skeleton-block"

interface SectorCardProps {
  title: string
  icon: React.ElementType
  accentRgb: string
  color?: string
  loading: boolean
  error: string | null
  children: React.ReactNode
  sparkline?: number[]
  onClick?: () => void
  onRetry?: () => void
}

function MiniSparkline({ data, accentRgb }: { data: number[]; accentRgb: string }) {
  if (!data?.length) return null
  const pts = data.map((v, i) => ({ v, i }))
  return (
    <div className="absolute inset-0 opacity-[0.08]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={pts} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <Area
            type="monotone"
            dataKey="v"
            stroke={`rgba(${accentRgb}, 0.6)`}
            strokeWidth={1}
            fill={`rgba(${accentRgb}, 0.3)`}
            fillOpacity={0.3}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function SectorOverviewCard({
  title,
  icon: Icon,
  accentRgb,
  color,
  loading,
  error,
  children,
  sparkline,
  onClick,
}: SectorCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!cardRef.current) return
    const rect = cardRef.current.getBoundingClientRect()
    cardRef.current.style.setProperty("--card-mouse-x", `${e.clientX - rect.left}px`)
    cardRef.current.style.setProperty("--card-mouse-y", `${e.clientY - rect.top}px`)
  }

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onClick={onClick}
      className="group relative cursor-pointer overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.03] to-white/[0.01] p-7 backdrop-blur-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-white/[0.15] hover:from-white/[0.05] hover:to-white/[0.02] hover:shadow-[0_8px_24px_-8px_rgba(0,0,0,.5)]"
    >
      {/* Mouse-tracked glow */}
      <div
        className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{
          background: `radial-gradient(500px circle at var(--card-mouse-x, 50%) var(--card-mouse-y, 50%), rgba(${accentRgb}, 0.18), transparent 40%)`,
        }}
      />
      {/* Top accent strip */}
      <div
        className="absolute left-0 right-0 top-0 h-0.5"
        style={{
          background: `linear-gradient(to right, rgba(${accentRgb}, 0.55), transparent)`,
        }}
      />

      {sparkline && !loading && !error && (
        <MiniSparkline data={sparkline} accentRgb={accentRgb} />
      )}

      <div className="relative z-10">
        {/* Header */}
        <div className="mb-5 flex items-center gap-3">
          <div
            className="rounded-lg bg-white/[0.04] p-2 transition-transform duration-300 group-hover:scale-110"
            style={{ color: `rgba(${accentRgb}, 0.9)` }}
          >
            <Icon className="h-5 w-5" />
          </div>
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {title}
          </h3>
        </div>

        {/* Content */}
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        ) : error ? (
          <div className="py-4">
            <p className="text-[13px] text-zinc-500">Sem dados</p>
            <p className="mt-1 text-[11px] text-zinc-600">{error}</p>
          </div>
        ) : (
          <div className="min-h-[100px] flex flex-col justify-center">
            {children}
          </div>
        )}

        {/* Footer */}
        <p className="mt-4 text-[10px] uppercase tracking-[0.15em] text-transparent transition-colors duration-150 group-hover:text-muted-foreground">
          Ver Detalhes →
        </p>
      </div>
    </div>
  )
}
