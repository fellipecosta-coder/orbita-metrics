"use client"

import { TrendingUp, TrendingDown } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import type { ReceitaMesAtualKpi } from "@/lib/types/receita"

const fmtBRL = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

interface Props {
  kpi: ReceitaMesAtualKpi
  metaSquadTotal: number
}

export function KpiHero({ kpi, metaSquadTotal }: Props) {
  const pct = Math.min(100, kpi.pct_meta_squad_total)
  const positivo = kpi.delta_meta >= 0

  return (
    <Card className="border-zinc-800/60 bg-zinc-950/40">
      <CardContent className="p-6">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Faturamento do mês — {kpi.mes}
          </p>
          <p className="mt-1 text-5xl font-semibold tabular-nums text-white">
            {fmtBRL(kpi.total)}
          </p>
          <p className="mt-2 text-sm text-zinc-400">
            Meta squad total: <span className="text-zinc-200">{fmtBRL(metaSquadTotal)}</span>{" "}
            <span className={positivo ? "text-emerald-400" : "text-rose-400"}>
              {positivo ? <TrendingUp className="inline h-3.5 w-3.5" /> : <TrendingDown className="inline h-3.5 w-3.5" />}{" "}
              {fmtBRL(kpi.delta_meta)} ({kpi.pct_meta_squad_total.toFixed(1)}%)
            </span>
          </p>
        </div>

        <div className="mt-5">
          <Progress value={pct} className="h-2.5" />
          <div className="mt-1.5 flex justify-between text-[11px] text-zinc-500">
            <span>0</span>
            <span>{kpi.pct_meta_squad_total.toFixed(1)}% da meta</span>
            <span>{fmtBRL(metaSquadTotal)}</span>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-3">
          <Sub label="Vendas novas" n={kpi.vendas_novas_n} total={kpi.vendas_novas_total} accent="emerald" />
          <Sub label="Renovações" n={kpi.renovacoes_n} total={kpi.renovacoes_total} accent="sky" />
          <Sub label="Ingressos" n={kpi.ingressos_n} total={kpi.ingressos_total} accent="amber" />
        </div>
      </CardContent>
    </Card>
  )
}

function Sub({
  label, n, total, accent,
}: { label: string; n: number; total: number; accent: "emerald" | "sky" | "amber" }) {
  const dot = { emerald: "bg-emerald-400", sky: "bg-sky-400", amber: "bg-amber-400" }[accent]
  return (
    <div className="rounded-md border border-zinc-800/80 bg-zinc-900/40 p-3">
      <div className="flex items-center gap-1.5">
        <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">{label}</span>
      </div>
      <p className="mt-1.5 text-lg font-semibold tabular-nums text-white">{fmtBRL(total)}</p>
      <p className="text-[11px] text-zinc-500">{n} {n === 1 ? "operação" : "operações"}</p>
    </div>
  )
}
