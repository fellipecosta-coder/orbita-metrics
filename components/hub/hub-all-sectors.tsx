"use client"

import {
  Users,
  Megaphone,
  UserCog,
  Package,
  Ticket,
} from "lucide-react"
import { useSectorSummary } from "@/hooks/use-sector-summary"
import { SectorOverviewCard } from "@/components/hub/sector-overview-card"
import { fmt, fmtNum } from "@/lib/format"
import type {
  ComercialSummary,
  MarketingSummary,
  RHSummary,
  ProdutoSummary,
  EventosSummary,
} from "@/lib/types"

interface Props {
  onSelectSector: (sector: string) => void
}

export function HubAllSectors({ onSelectSector }: Props) {
  const comercial = useSectorSummary<ComercialSummary>("comercial")
  const marketing = useSectorSummary<MarketingSummary>("marketing")
  const rh = useSectorSummary<RHSummary>("rh")
  const produto = useSectorSummary<ProdutoSummary>("produto")
  const eventos = useSectorSummary<EventosSummary>("eventos")

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 stagger-children">
      {/* Comercial */}
      <SectorOverviewCard
        title="Comercial"
        icon={Users}
        accentRgb="59, 130, 246"
        loading={comercial.loading}
        error={comercial.error}
        sparkline={comercial.data?.sparklines?.faturamento}
        onClick={() => onSelectSector("comercial")}
        onRetry={comercial.refetch}
      >
        {comercial.data && (
          <>
            <p className="text-2xl font-bold font-heading tracking-tight text-white">
              {fmt(comercial.data.faturamento)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">Faturamento</p>
            <div className="mt-3 flex items-center gap-4 text-[12px] tabular-nums text-zinc-300">
              <span>{fmtNum(comercial.data.volume_vendas)} vendas</span>
              <span className="text-zinc-600">|</span>
              <span>{fmtNum(comercial.data.total_leads)} leads</span>
            </div>
          </>
        )}
      </SectorOverviewCard>

      {/* Marketing */}
      <SectorOverviewCard
        title="Marketing"
        icon={Megaphone}
        accentRgb="168, 85, 247"
        loading={marketing.loading}
        error={marketing.error}
        sparkline={marketing.data?.sparklines?.leads}
        onClick={() => onSelectSector("marketing")}
        onRetry={marketing.refetch}
      >
        {marketing.data && (
          <>
            <p className="text-2xl font-bold font-heading tracking-tight text-white">
              {fmt(marketing.data.total_investido)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">Investimento</p>
            <div className="mt-3 flex items-center gap-4 text-[12px] tabular-nums text-zinc-300">
              <span>CPL {fmt(marketing.data.cpl_medio)}</span>
              <span className="text-zinc-600">|</span>
              <span>{fmtNum(marketing.data.total_leads)} leads</span>
            </div>
          </>
        )}
      </SectorOverviewCard>

      {/* RH */}
      <SectorOverviewCard
        title="RH"
        icon={UserCog}
        accentRgb="244, 63, 94"
        loading={rh.loading}
        error={rh.error}
        sparkline={rh.data?.trend}
        onClick={() => onSelectSector("rh")}
        onRetry={rh.refetch}
      >
        {rh.data && (
          <>
            <p className="text-2xl font-bold font-heading tracking-tight text-white">
              {fmtNum(rh.data.ativos)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">Colaboradores ativos</p>
            <div className="mt-3 flex items-center gap-4 text-[12px] tabular-nums text-zinc-300">
              <span>Turnover {rh.data.turnover_rate}%</span>
              <span className="text-zinc-600">|</span>
              <span>eNPS {rh.data.enps}</span>
            </div>
          </>
        )}
      </SectorOverviewCard>

      {/* Produto */}
      <SectorOverviewCard
        title="Produto"
        icon={Package}
        accentRgb="16, 185, 129"
        loading={produto.loading}
        error={produto.error}
        sparkline={produto.data?.trend}
        onClick={() => onSelectSector("produto")}
        onRetry={produto.refetch}
      >
        {produto.data && (
          <>
            <p className="text-2xl font-bold font-heading tracking-tight text-white">
              {fmtNum(produto.data.base_ativa)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">Base ativa</p>
            <div className="mt-3 flex items-center gap-4 text-[12px] tabular-nums text-zinc-300">
              <span>{fmtNum(produto.data.renovacoes_mes)} renovacoes</span>
              <span className="text-zinc-600">|</span>
              <span>Churn {produto.data.churn_rate === null ? "—" : `${produto.data.churn_rate}%`}</span>
            </div>
          </>
        )}
      </SectorOverviewCard>

      {/* Eventos */}
      <SectorOverviewCard
        title="Eventos"
        icon={Ticket}
        accentRgb="245, 158, 11"
        loading={eventos.loading}
        error={eventos.error}
        sparkline={eventos.data?.trend}
        onClick={() => onSelectSector("eventos")}
        onRetry={eventos.refetch}
      >
        {eventos.data && (
          <>
            <p className="text-2xl font-bold font-heading tracking-tight text-white">
              {fmtNum(eventos.data.ingressos_vendidos)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">Ingressos vendidos</p>
            <div className="mt-3 flex items-center gap-4 text-[12px] tabular-nums text-zinc-300">
              <span>{fmt(eventos.data.receita)}</span>
              <span className="text-zinc-600">|</span>
              <span>{eventos.data.ocupacao}% ocupacao</span>
            </div>
          </>
        )}
      </SectorOverviewCard>
    </div>
  )
}
