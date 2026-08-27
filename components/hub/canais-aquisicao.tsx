"use client"

import { Megaphone, Sprout } from "lucide-react"
import { AquisicaoSplit } from "@/components/hub/aquisicao-split"
import { DeltaBadge } from "@/components/ui/delta-badge"
import { fmt, fmtNum } from "@/lib/format"
import type { MarketingSummary } from "@/lib/types"

interface Props {
  data: MarketingSummary
  delta?: {
    leads_ads?: number | null
    leads_organico?: number | null
    total_investido?: number | null
    cpl_medio?: number | null
    mql_rate?: number | null
  }
  compareLabel?: string
}

const PAGO_RGB = "168, 85, 247"
const ORG_RGB = "161, 161, 170"

export function CanaisAquisicao({ data, delta, compareLabel }: Props) {
  const total = data.leads_ads + data.leads_organico
  const pagoShare = total > 0 ? (data.leads_ads / total) * 100 : 0
  const orgShare = total > 0 ? (data.leads_organico / total) * 100 : 0

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
        <div className="flex items-baseline justify-between">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
            Mix de aquisicao
          </p>
          <p className="text-[11px] tabular-nums text-zinc-500">
            {fmtNum(total)} leads no periodo
          </p>
        </div>
        <AquisicaoSplit
          ads={data.leads_ads}
          org={data.leads_organico}
          variant="expanded"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ChannelCard
          icon={Megaphone}
          accentRgb={PAGO_RGB}
          title="Pago"
          subtitle="Trafego de campanhas"
          leads={data.leads_ads}
          share={pagoShare}
          deltaLeads={delta?.leads_ads}
          compareLabel={compareLabel}
          metrics={[
            {
              label: "Investido",
              value: fmt(data.total_investido),
              delta: delta?.total_investido,
            },
            {
              label: "CPL",
              value: fmt(data.cpl_medio),
              delta: delta?.cpl_medio,
              deltaInverse: true,
            },
          ]}
        />

        <ChannelCard
          icon={Sprout}
          accentRgb={ORG_RGB}
          title="Organico"
          subtitle="Trafego sem investimento direto"
          leads={data.leads_organico}
          share={orgShare}
          deltaLeads={delta?.leads_organico}
          compareLabel={compareLabel}
          metrics={[
            {
              label: "Taxa MQL",
              value: `${data.mql_rate}%`,
              delta: delta?.mql_rate,
              note: "agregada (todos canais)",
            },
          ]}
        />
      </div>
    </div>
  )
}

interface ChannelCardProps {
  icon: React.ElementType
  accentRgb: string
  title: string
  subtitle: string
  leads: number
  share: number
  deltaLeads?: number | null
  compareLabel?: string
  metrics: {
    label: string
    value: string
    delta?: number | null
    deltaInverse?: boolean
    note?: string
  }[]
}

function ChannelCard({
  icon: Icon,
  accentRgb,
  title,
  subtitle,
  leads,
  share,
  deltaLeads,
  compareLabel,
  metrics,
}: ChannelCardProps) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02] p-6">
      <div
        className="absolute left-0 right-0 top-0 h-px"
        style={{
          background: `linear-gradient(90deg, transparent, rgba(${accentRgb}, 0.4), transparent)`,
        }}
      />

      <div className="mb-5 flex items-center gap-3">
        <div
          className="rounded-lg bg-white/[0.04] p-2"
          style={{ color: `rgba(${accentRgb}, 0.9)` }}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-400">
            {title}
          </h3>
          <p className="text-[11px] text-zinc-600">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-baseline gap-3">
        <p className="text-3xl font-bold font-heading tracking-tight tabular-nums text-white">
          {fmtNum(leads)}
        </p>
        {deltaLeads != null && (
          <DeltaBadge pct={deltaLeads} compareLabel={compareLabel} size="md" />
        )}
      </div>
      <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
        {share.toFixed(share < 10 && share > 0 ? 1 : 0)}% do total · leads
      </p>

      {metrics.length > 0 && (
        <div className="mt-5 grid gap-3 border-t border-white/[0.04] pt-4 sm:grid-cols-2">
          {metrics.map((m) => (
            <div key={m.label}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-600">
                {m.label}
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <p className="text-base font-semibold tabular-nums text-zinc-200">
                  {m.value}
                </p>
                {m.delta != null && (
                  <DeltaBadge
                    pct={m.delta}
                    inverse={m.deltaInverse}
                    compareLabel={compareLabel}
                  />
                )}
              </div>
              {m.note && (
                <p className="mt-0.5 text-[10px] text-zinc-600">{m.note}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
