"use client"

import { AlertCircle, RefreshCw, Wallet } from "lucide-react"

import { useReceitaLive } from "@/hooks/use-receita-live"
import { KpiHero } from "@/components/financeiro/kpi-hero"
import { HistoricoMensal } from "@/components/financeiro/historico-mensal"
import { RankingClosers } from "@/components/financeiro/ranking-closers"
import { BreakdownProduto } from "@/components/financeiro/breakdown-produto"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { SourceBadge } from "@/components/ui/source-badge"
import { Skeleton } from "@/components/ui/skeleton-block"
import { PageHeader } from "@/components/layout/page-header"

export default function FinanceiroPage() {
  const { data, loading, error, lastFetched, refetch } = useReceitaLive()

  if (loading && !data) {
    return (
      <>
        <PageHeader>
          <div className="mx-auto max-w-7xl px-6 py-3">
            <Header lastFetched={null} refetch={refetch} loading />
          </div>
        </PageHeader>
        <div className="mx-auto max-w-7xl px-6 py-8">
          <div className="space-y-4">
            <Skeleton className="h-48" />
            <div className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-80" />
              <Skeleton className="h-80" />
            </div>
            <Skeleton className="h-80" />
          </div>
        </div>
      </>
    )
  }

  if (error && !data) {
    return (
      <>
        <PageHeader>
          <div className="mx-auto max-w-7xl px-6 py-3">
            <Header lastFetched={lastFetched} refetch={refetch} loading={loading} />
          </div>
        </PageHeader>
        <div className="mx-auto max-w-7xl px-6 py-8">
          <Card className="border-rose-900/40 bg-rose-950/30">
            <CardContent className="flex items-start gap-3 p-6">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
              <div>
                <h3 className="font-medium text-rose-200">Erro ao carregar dados</h3>
                <p className="mt-1 text-sm text-rose-300/80">{error}</p>
                <Button
                  onClick={refetch}
                  variant="outline"
                  size="sm"
                  className="mt-3 border-rose-800/60 text-rose-200 hover:bg-rose-900/30"
                >
                  Tentar novamente
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </>
    )
  }

  if (!data) return null

  return (
    <>
      <PageHeader>
        <div className="mx-auto max-w-7xl px-6 py-3">
          <Header lastFetched={lastFetched} refetch={refetch} loading={loading} />
        </div>
      </PageHeader>
      <div className="mx-auto max-w-7xl px-6 py-8">
      {data.warnings.length > 0 && (
        <Card className="mt-4 border-amber-900/40 bg-amber-950/20">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="space-y-0.5">
              {data.warnings.map((w, i) => (
                <p key={i} className="text-xs text-amber-200/80">{w}</p>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="mt-6 space-y-6">
        <KpiHero kpi={data.kpi_mes_atual} metaSquadTotal={data.meta_squad_total} />

        <HistoricoMensal data={data.historico_mensal} />

        <div className="grid gap-6 lg:grid-cols-2">
          <RankingClosers data={data.ranking_closers_mes} mes={data.mes_atual} />
          <BreakdownProduto data={data.breakdown_produto_mes} mes={data.mes_atual} />
        </div>

        <FontesNote
          fontes={data.fontes}
          stats={data.stats}
          parserHealth={data.parser_health}
        />
      </div>
      </div>
    </>
  )
}

function Header({
  lastFetched, refetch, loading,
}: { lastFetched: Date | null; refetch: () => void; loading: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="rounded-lg bg-emerald-500/10 p-2">
          <Wallet className="h-5 w-5 text-emerald-400" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Receita Live
          </h1>
          <p className="text-[12px] text-zinc-500">
            Faturamento consolidado de vendas novas, renovações e ingressos.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/5 text-[10px] uppercase tracking-wider text-emerald-400">
          v1 — apresentação
        </Badge>
        {lastFetched && (
          <span className="text-[11px] text-zinc-500">
            Atualizado às{" "}
            {lastFetched.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
        <Button
          onClick={refetch}
          disabled={loading}
          variant="outline"
          size="sm"
          className="border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>
    </div>
  )
}

function FontesNote({
  fontes, stats, parserHealth,
}: {
  fontes: { vendas_novas: string; renovacoes: string; ingressos: string }
  stats: { vendas_slack_total: number; renovacoes_total: number; ingressos_total: number }
  parserHealth: { zoho_deal_id_pct: number; montante_nonzero_pct: number }
}) {
  return (
    <Card className="border-zinc-900/60 bg-zinc-950/20">
      <CardContent className="p-5">
        <h4 className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          Fontes de dados (sem dedup — escopos disjuntos)
        </h4>
        <div className="mt-3 grid gap-3 text-[12px] text-zinc-400 md:grid-cols-3">
          <div>
            <p className="font-medium text-emerald-400">Vendas novas</p>
            <p className="text-zinc-500">{fontes.vendas_novas}</p>
            <p className="mt-1 text-zinc-500">
              {stats.vendas_slack_total} mensagens parseadas •
              {" "}{parserHealth.montante_nonzero_pct.toFixed(0)}% c/ valor •
              {" "}{parserHealth.zoho_deal_id_pct.toFixed(0)}% c/ zoho_id
            </p>
          </div>
          <div>
            <p className="font-medium text-sky-400">Renovações</p>
            <p className="text-zinc-500">{fontes.renovacoes}</p>
            <p className="mt-1 text-zinc-500">{stats.renovacoes_total} registros</p>
          </div>
          <div>
            <p className="flex items-center gap-2 font-medium text-amber-400">
              Ingressos <SourceBadge source="eventos" />
            </p>
            <p className="text-zinc-500">{fontes.ingressos}</p>
            <p className="mt-1 text-zinc-500">{stats.ingressos_total} transações</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
