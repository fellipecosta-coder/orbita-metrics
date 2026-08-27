"use client"

// Hub Produto — Customer Success.
// 3 abas: Visão Geral (KPIs + NPS + funil checkup), Saúde (engajamento + dimensões),
// Receita & Vencimentos (revenue + à vencer + churn).

import { Fragment, useEffect, useState } from "react"
import { DEFAULT_PERIOD } from "@/lib/metrics/types"
import dynamic from "next/dynamic"
import {
  RefreshCw,
  Users,
  Heart,
  CalendarClock,
  TrendingDown,
  Wallet,
  Smile,
  AlertTriangle,
  Phone,
  MessageCircle,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { SourceBadge } from "@/components/ui/source-badge"
import { fmtDateShort } from "@/lib/format"

const ChatChart = dynamic(
  () => import("@/components/chat/chat-chart").then((m) => ({ default: m.ChatChart })),
  { ssr: false },
)

// ───── Tipos das APIs ─────
interface CarteiraResp {
  total: number
  acompanhamento_puro: number
  auroras: number
  mentorias: number
  outros: number
  tier: { entrada: number; mediano: number; top_tier: number; "—": number }
  streaks: {
    com_dado: number
    ativas: number
    media: number
    distribuicao: Record<string, number>
  }
  inadimplencia: {
    total: number
    pct: number
    lista: Array<{
      mentee_id: string
      nome: string | null
      produto: string | null
      guardia_cs_id: string | null
      guardia_nome: string | null
      data_vencimento: string | null
    }>
  }
  breakdown: {
    produto: { produto: string; qtd: number; pct: number }[]
    oferta: { oferta: string; qtd: number; pct: number }[]
    estagio: { estagio: string; qtd: number }[]
    ciclo: Record<string, number>
    guardia: { guardia_cs_id: string; nome: string | null; qtd: number }[]
  }
}
interface AlertasResp {
  kpis: {
    total_abertos: number
    por_severidade: { alta: number; media: number; info: number; baixa: number }
    idade_media_dias: number
    mais_antigo_dias: number
    abertos_mais_30d: number
    tipos_distintos: number
    cs_envolvidas: number
    trilhas_afetadas: number
  }
  por_tipo: { type: string; qtd: number; idade_media: number; severidade_topo: string }[]
  por_guardia: {
    cs_id: string
    nome: string | null
    total: number
    por_severidade: { alta: number; media: number; info: number }
    por_tipo: Record<string, number>
  }[]
  trilhas_prioritarias: Array<{
    mentee_id: string
    nome: string | null
    produto: string | null
    guardia_cs_id: string | null
    guardia_nome: string | null
    data_vencimento: string | null
    qtd_alertas: number
    tipos: string[]
    tem_alta: boolean
  }>
  lista: Array<{
    id: string
    mentee_id: string | null
    mentee_nome: string | null
    mentee_produto: string | null
    mentee_data_vencimento: string | null
    cs_id: string | null
    cs_nome: string | null
    type: string
    severity: string
    triggered_at: string
    idade_dias: number
    notes: string | null
  }>
}
interface EixoStats {
  media: number
  mediana: number
  max: number
  min: number
}
interface GuardiaScored {
  cs_id: string
  nome: string | null
  ranking: number
  score_geral: number
  carteira: {
    total: number
    acompanhamento: number
    onboarding: number
    em_renovacao: number
    pausada: number
    auroras: number
    mentorias: number
    churn_total: number
    tier_entrada: number
    tier_mediano: number
    tier_top: number
  }
  saude: { media: number; n: number; eixo: number }
  engajamento: {
    com_call_7d: number
    com_call_30d: number
    sem_call: number
    pct_30d: number
    streak_medio: number
    streak_n: number
    eixo: number
  }
  satisfacao: {
    csat_acomp_media: number | null
    csat_acomp_n: number
    csat_onb_media: number | null
    csat_onb_n: number
    nps_score: number | null
    nps_n: number
    eixo: number
  }
  retencao: {
    renov_total: number
    renov_completa: number
    renov_cancelada: number
    ascensoes: number
    taxa_renov: number | null
    churn_rate: number
    eixo: number
  }
  evolucao: {
    atingimento_medio: number | null
    atingimento_n: number
    crescimento_medio: number | null
    crescimento_n: number
    cadastro_60d: number
    pct_cadastro_60d: number
    eixo: number
  }
  operacional: {
    alertas_abertos: number
    alertas_alta: number
    inadimplentes: number
    alertas_por_mentee: number
  }
}
interface GuardiasResp {
  benchmark: {
    total_guardias: number
    carteira_ativa_total: number
    score_geral: EixoStats
    saude: EixoStats
    engajamento: EixoStats
    satisfacao: EixoStats
    retencao: EixoStats
    evolucao: EixoStats
    top: { cs_id: string; nome: string | null; score: number }[]
    bottom: { cs_id: string; nome: string | null; score: number }[]
  }
  guardias: GuardiaScored[]
}
interface VozesResp {
  stats: {
    total_comentarios: number
    por_classificacao: { promotora: number; passiva: number; detratora: number; neutra: number }
    por_source: Record<string, number>
  }
  sintese: {
    resumo_executivo: string
    topicos: Array<{
      titulo: string
      descricao: string
      tipo: "risco" | "elogio" | "oportunidade"
      prioridade: "alta" | "media" | "baixa"
      acao_sugerida: string
    }>
  } | null
  sintese_erro: string | null
  comentarios: Array<{
    source: string
    submitted_at: string
    nome: string | null
    produto: string | null
    score: number | null
    classificacao: string
    campo: string
    texto: string
  }>
}
interface AVencerItem {
  mentee_id: string
  nome: string | null
  produto: string | null
  oferta: string | null
  data_vencimento: string
  dias_restantes: number
  guardia_cs_id: string | null
  guardia_nome: string | null
  ciclo: number | null
  valor_estimado: number
  valor_fonte: "venda" | "estimativa" | "indefinido"
  ultima_venda_data: string | null
  tipo_ultima_venda: string | null
}
interface AVencerResp {
  hoje: string
  total_30d: number
  total_60d: number
  total_90d: number
  total_vencidos: number
  valor_30d: number
  valor_60d: number
  valor_90d: number
  valor_vencidos: number
  por_produto: { produto: string; qtd: number; valor: number }[]
  por_guardia: { cs_id: string; nome: string | null; qtd: number; valor: number }[]
  buckets: {
    vencidos: AVencerItem[]
    ate_30d: AVencerItem[]
    ate_60d: AVencerItem[]
    ate_90d: AVencerItem[]
  }
}
interface ChurnResp {
  precoce_dias: number
  kpis: {
    churn_total: number
    churn_no_periodo: number
    precoces_total: number
    precoces_no_periodo: number
    nao_precoces_total: number
    nao_renovacao: number
    pct_precoce: number
  }
  breakdown_produto: { produto: string; qtd: number }[]
}
interface NpsBucket {
  total: number
  promotoras: number
  passivas: number
  detratoras: number
  nps: number
  pct_promotoras: number
  pct_passivas: number
  pct_detratoras: number
}
interface NpsResp {
  total_respostas_alltime: number
  total_respostas_periodo: number
  nps_periodo: NpsBucket
  nps_checkup: NpsBucket
  nps_form_standalone: NpsBucket
  comentarios: Array<{
    submitted_at: string
    score: number
    classificacao: string
    source: string
    nome: string | null
    produto: string | null
    sugestao: string | null
    maior_desafio: string | null
  }>
}
interface CsatBlock {
  total_respostas: number
  respostas_validas: number
  media: number
  pct_satisfeitas: number
  pct_insatisfeitas: number
  por_campo: { campo: string; media: number; n: number }[]
}
interface CsatResp {
  acompanhamento: { periodo: CsatBlock; alltime: CsatBlock }
  onboarding: { periodo: CsatBlock; alltime: CsatBlock }
}
interface CheckupResp {
  total_respostas: number
  total_alltime: number
  nps: {
    score: number
    promotoras: number
    passivas: number
    detratoras: number
    nota_media: number
  }
  funil_novos: {
    total_leads: number
    total_agendaram: number
    total_compareceram: number
    total_vendas: number
    ticket_medio: number
    taxa_lead_to_agend: number
    taxa_agend_to_comp: number
    taxa_comp_to_venda: number
  }
  financeiro_agregado: {
    faturamento_total: number
    meta_total: number
    atingimento_pct: number
    investimento_trafego_total: number
    cac: number
  }
  respostas_por_mes: { mes: string; qtd: number }[]
}
interface RevenueResp {
  kpis: {
    montante_total: number
    cash_total: number
    forecast_montante: number | null
    delta_montante_pct: number | null
    delta_cash_pct: number | null
    mrr_estimado: number
    base_ativa: number
  }
  breakdown_tipo: {
    novos: { qtd: number; montante: number; cash: number }
    renovacoes: { qtd: number; montante: number; cash: number }
    ascensoes: { qtd: number; montante: number; cash: number }
  }
  daily: { dia: string; montante: number; cash: number; qtd: number }[]
}
interface EngajamentoResp {
  base_ativa: number
  mentees_avaliadas: number
  score_medio: number
  distribuicao_risco: { critico: number; atencao: number; medio: number; saudavel: number }
  pct_em_risco: number
  dimensoes: { dimensao: string; media: number; n: number; pct_zeros: number }[]
  calls: {
    com_call_7d: number
    com_call_30d: number
    sem_call: number
    pct_com_call_30d: number
    pct_sem_call: number
  }
  em_risco_critico: Array<{
    mentee_id: string
    nome: string | null
    produto: string | null
    score: number
    ultima_call: string | null
    dias_sem_call: number | null
  }>
}

// ───── Util ─────
function fmtBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
}
function fmtBRLcompact(v: number) {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${Math.round(v / 1_000)}k`
  return `R$ ${v.toFixed(0)}`
}
const fmtDate = fmtDateShort

const PERIOD_OPTIONS = [
  { value: "mtd", label: "Mês até hoje" },
  { value: "this_month", label: "Mês inteiro" },
  { value: "last_30_days", label: "Últimos 30 dias" },
  { value: "this_quarter", label: "Trimestre" },
  { value: "ytd", label: "Ano (YTD)" },
]

const TABS = [
  { id: "overview", label: "Visão geral" },
  { id: "guardias", label: "Guardiãs" },
  { id: "saude", label: "Saúde da carteira" },
  { id: "alertas", label: "Alertas operacionais" },
  { id: "vozes", label: "Vozes da base" },
  { id: "receita", label: "Receita & vencimentos" },
] as const
type TabId = typeof TABS[number]["id"]

// ───── Page ─────
export default function ProdutoPage() {
  const [periodo, setPeriodo] = useState<string>(DEFAULT_PERIOD)
  const [tab, setTab] = useState<TabId>("overview")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [carteira, setCarteira] = useState<CarteiraResp | null>(null)
  const [aVencer, setAVencer] = useState<AVencerResp | null>(null)
  const [churn, setChurn] = useState<ChurnResp | null>(null)
  const [nps, setNps] = useState<NpsResp | null>(null)
  const [csat, setCsat] = useState<CsatResp | null>(null)
  const [checkup, setCheckup] = useState<CheckupResp | null>(null)
  const [revenue, setRevenue] = useState<RevenueResp | null>(null)
  const [engajamento, setEngajamento] = useState<EngajamentoResp | null>(null)
  const [vozes, setVozes] = useState<VozesResp | null>(null)
  const [loadingVozes, setLoadingVozes] = useState(false)
  const [guardias, setGuardias] = useState<GuardiasResp | null>(null)
  const [alertas, setAlertas] = useState<AlertasResp | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [car, av, ch, np, cs, cu, rv, en, gd, al] = await Promise.all([
        fetch(`/api/produto/carteira`).then((r) => r.json()),
        fetch(`/api/produto/a-vencer`).then((r) => r.json()),
        fetch(`/api/produto/churn?periodo=${periodo}`).then((r) => r.json()),
        fetch(`/api/produto/nps?periodo=${periodo}`).then((r) => r.json()),
        fetch(`/api/produto/csat?periodo=${periodo}`).then((r) => r.json()),
        fetch(`/api/produto/checkup?periodo=${periodo}`).then((r) => r.json()),
        fetch(`/api/produto/revenue?periodo=${periodo}`).then((r) => r.json()),
        fetch(`/api/produto/engajamento`).then((r) => r.json()),
        fetch(`/api/produto/guardias`).then((r) => r.json()),
        fetch(`/api/produto/alertas`).then((r) => r.json()),
      ])
      setCarteira(car)
      setAVencer(av)
      setChurn(ch)
      setNps(np)
      setCsat(cs)
      setCheckup(cu)
      setRevenue(rv)
      setEngajamento(en)
      setGuardias(gd)
      setAlertas(al)
    } catch (e) {
      setError(e instanceof Error ? e.message : "erro")
    } finally {
      setLoading(false)
    }
  }

  // Vozes carrega sob demanda — chamada Claude leva ~30s
  async function loadVozes() {
    if (loadingVozes) return
    setLoadingVozes(true)
    try {
      const r = await fetch(`/api/produto/vozes?periodo=${periodo}`)
      const j = await r.json()
      setVozes(j)
    } catch (e) {
      console.error(e)
    } finally {
      setLoadingVozes(false)
    }
  }
  useEffect(() => {
    load()
  }, [periodo]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader>
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-8 pt-4 pb-2">
        <a href="/hub" className="text-[12px] text-zinc-500 transition-colors hover:text-zinc-200">
          Órbita
        </a>
        <span className="text-xs text-zinc-700">/</span>
        <span className="text-[12px] font-semibold tracking-tight text-zinc-200">Produto</span>

        <div className="ml-auto flex items-center gap-3">
          {carteira && (
            <div className="mr-1 flex items-center gap-4">
              <div className="text-right">
                <p className="text-sm font-bold tabular-nums text-zinc-100">
                  {carteira.total.toLocaleString("pt-BR")}
                </p>
                <p className="text-[9px] uppercase tracking-wide text-zinc-500">Base ativa</p>
              </div>
              {nps?.nps_periodo && (
                <div className="text-right">
                  <p className="text-sm font-bold tabular-nums text-emerald-300">
                    {nps.nps_periodo.nps}
                  </p>
                  <p className="text-[9px] uppercase tracking-wide text-zinc-500">NPS</p>
                </div>
              )}
              {revenue?.kpis && (
                <div className="text-right">
                  <p className="text-sm font-bold tabular-nums text-zinc-100">
                    {fmtBRLcompact(revenue.kpis.mrr_estimado)}
                  </p>
                  <p className="text-[9px] uppercase tracking-wide text-zinc-500">MRR est.</p>
                </div>
              )}
              <div className="mx-1 h-8 w-px bg-white/[0.08]" />
            </div>
          )}
          <select
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value)}
            className="h-7 rounded border border-white/[0.08] bg-white/[0.02] px-2 text-[11px] text-zinc-200 outline-none transition-colors hover:border-white/[0.16] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value} className="bg-zinc-900">
                {o.label}
              </option>
            ))}
          </select>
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

        <div className="mx-auto flex max-w-[1440px] items-center gap-0.5 px-8 pb-0">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id)
              if (t.id === "vozes" && !vozes && !loadingVozes) loadVozes()
            }}
            className={`-mb-px border-b-2 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.12em] transition-colors ${
              tab === t.id
                ? "border-emerald-400/70 text-zinc-100"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {t.label}
          </button>
        ))}
        </div>
      </PageHeader>

      <div className="mx-auto max-w-[1440px] px-8 py-6">
      <p className="text-[12.5px] text-zinc-500">
        Customer Success — saúde, engajamento e receita da carteira ativa.
      </p>

      {error && (
        <div className="mt-6 rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-[12px] text-rose-300">
          Erro: {error}
        </div>
      )}

      <div className="mt-6">
        {tab === "overview" && (
          <OverviewTab
            carteira={carteira}
            nps={nps}
            csat={csat}
            checkup={checkup}
            engajamento={engajamento}
          />
        )}
        {tab === "guardias" && <GuardiasTab guardias={guardias} />}
        {tab === "saude" && (
          <SaudeTab carteira={carteira} engajamento={engajamento} csat={csat} nps={nps} />
        )}
        {tab === "alertas" && <AlertasTab alertas={alertas} />}
        {tab === "vozes" && (
          <VozesTab vozes={vozes} loading={loadingVozes} onReload={loadVozes} />
        )}
        {tab === "receita" && <ReceitaTab revenue={revenue} aVencer={aVencer} churn={churn} />}
      </div>
      </div>
    </>
  )
}

// ───── TAB: Visão Geral ─────
function OverviewTab({
  carteira,
  nps,
  csat,
  checkup,
  engajamento,
}: {
  carteira: CarteiraResp | null
  nps: NpsResp | null
  csat: CsatResp | null
  checkup: CheckupResp | null
  engajamento: EngajamentoResp | null
}) {
  if (!carteira || !nps || !csat || !engajamento) return <Loading />

  return (
    <div className="space-y-8">
      {/* KPI hero */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard
          icon={Users}
          accent="emerald"
          label="Carteira ativa"
          value={carteira.total.toLocaleString("pt-BR")}
          sub={
            <span className="text-zinc-500">
              {carteira.acompanhamento_puro} em acompanhamento puro
            </span>
          }
        />
        <KpiCard
          icon={Smile}
          accent={
            nps.nps_periodo.nps >= 50 ? "emerald" : nps.nps_periodo.nps >= 30 ? "amber" : "rose"
          }
          label="NPS no período"
          value={String(nps.nps_periodo.nps)}
          sub={
            <span className="text-zinc-500">
              {nps.nps_periodo.promotoras}P · {nps.nps_periodo.passivas}p ·{" "}
              {nps.nps_periodo.detratoras}D · {nps.total_respostas_periodo} resp.{" "}
              <SourceBadge source="orbitaforms" />
            </span>
          }
        />
        <KpiCard
          icon={Phone}
          accent={csat.acompanhamento.alltime.media >= 4 ? "emerald" : "amber"}
          label="CSAT pós-call"
          value={csat.acompanhamento.alltime.media.toFixed(2)}
          sub={
            <span className="text-zinc-500">
              {csat.acompanhamento.alltime.pct_satisfeitas.toFixed(0)}% ≥ 4 · n=
              {csat.acompanhamento.alltime.respostas_validas}{" "}
              <SourceBadge source="orbitaforms" />
            </span>
          }
        />
        <KpiCard
          icon={Heart}
          accent={
            engajamento.score_medio >= 50
              ? "emerald"
              : engajamento.score_medio >= 30
                ? "amber"
                : "rose"
          }
          label="Health Score médio"
          value={engajamento.score_medio.toFixed(1)}
          sub={
            <span className="text-zinc-500">
              {engajamento.pct_em_risco.toFixed(1)}% em risco ({engajamento.distribuicao_risco.critico} críticas)
            </span>
          }
        />
      </section>

      {/* NPS detalhado */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle trailing={<SourceBadge source="orbitaforms" />}>NPS — distribuição</SectionTitle>
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
            <NpsBar
              label="Promotoras 9-10"
              value={nps.nps_periodo.pct_promotoras}
              count={nps.nps_periodo.promotoras}
              color="emerald"
            />
            <div className="mt-2.5" />
            <NpsBar
              label="Passivas 7-8"
              value={nps.nps_periodo.pct_passivas}
              count={nps.nps_periodo.passivas}
              color="amber"
            />
            <div className="mt-2.5" />
            <NpsBar
              label="Detratoras 0-6"
              value={nps.nps_periodo.pct_detratoras}
              count={nps.nps_periodo.detratoras}
              color="rose"
            />
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.04] pt-3 text-[11px]">
              <div>
                <div className="text-zinc-500">Via checkup-mensal</div>
                <div className="text-zinc-200">
                  NPS {nps.nps_checkup.nps} · n={nps.nps_checkup.total}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Via form NPS standalone</div>
                <div className="text-zinc-400">
                  NPS {nps.nps_form_standalone.nps} · n={nps.nps_form_standalone.total}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div>
          <SectionTitle>Composição da carteira</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Produto</th>
                  <th className="px-3 py-2 text-right">Qtd</th>
                  <th className="px-3 py-2 text-right">%</th>
                </tr>
              </thead>
              <tbody>
                {carteira.breakdown.produto.map((p) => (
                  <tr key={p.produto} className="border-b border-white/[0.04] last:border-0">
                    <td className="px-3 py-2 text-[12px] text-zinc-300">{p.produto}</td>
                    <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-zinc-100">
                      {p.qtd}
                    </td>
                    <td className="px-3 py-2 text-right text-[11px] tabular-nums text-zinc-500">
                      {p.pct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Tier + Streak + Inadimplência — segmentação estrutural */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Tier da carteira
          </div>
          <div className="mt-3 space-y-2">
            <TierRow
              label="Top tier"
              qtd={carteira.tier.top_tier}
              total={carteira.total}
              color="emerald"
            />
            <TierRow
              label="Mediano"
              qtd={carteira.tier.mediano}
              total={carteira.total}
              color="cyan"
            />
            <TierRow
              label="Entrada"
              qtd={carteira.tier.entrada}
              total={carteira.total}
              color="zinc"
            />
            {carteira.tier["—"] > 0 && (
              <TierRow
                label="Sem assignment"
                qtd={carteira.tier["—"]}
                total={carteira.total}
                color="zinc"
              />
            )}
          </div>
          <div className="mt-3 border-t border-white/[0.04] pt-2 text-[10px] text-zinc-600">
            Fonte: cs_assignments (Hub-trilha)
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Consistência (streak de cadastro mensal de receita)
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[22px] font-bold tabular-nums text-zinc-100">
              {carteira.streaks.media}
            </span>
            <span className="text-[11px] text-zinc-500">meses médio</span>
          </div>
          <div className="text-[11px] text-zinc-500">
            {carteira.streaks.ativas} de {carteira.streaks.com_dado} com streak {">"} 0
          </div>
          <div className="mt-3 space-y-1.5">
            {Object.entries(carteira.streaks.distribuicao).map(([k, v]) => {
              const pct = carteira.streaks.com_dado > 0
                ? (v / carteira.streaks.com_dado) * 100
                : 0
              return (
                <div key={k}>
                  <div className="flex items-baseline justify-between text-[11px]">
                    <span className="text-zinc-400">{k} mês{k === "1" ? "" : "es"}</span>
                    <span className="tabular-nums text-zinc-500">
                      {v} · {pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-white/[0.04]">
                    <div
                      className="h-full bg-cyan-400/60"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.03] p-5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-rose-300">
            Inadimplência
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[22px] font-bold tabular-nums text-zinc-100">
              {carteira.inadimplencia.total}
            </span>
            <span className="text-[11px] text-zinc-500">
              · {carteira.inadimplencia.pct}% da base
            </span>
          </div>
          <div className="mt-3 space-y-1.5 text-[12px]">
            {carteira.inadimplencia.lista.slice(0, 5).map((m) => (
              <div
                key={m.mentee_id}
                className="flex items-baseline justify-between border-b border-rose-500/10 py-1 last:border-0"
              >
                <span className="text-zinc-300">{m.nome || "—"}</span>
                <span className="text-[10px] text-zinc-500">{m.produto || "—"}</span>
              </div>
            ))}
          </div>
          {carteira.inadimplencia.total > 5 && (
            <div className="mt-2 text-[10px] text-zinc-500">
              + {carteira.inadimplencia.total - 5} outras
            </div>
          )}
          <div className="mt-3 border-t border-rose-500/10 pt-2 text-[10px] text-zinc-600">
            Fonte: cs_mentee_dimensions.inadimplente ∪ alerts type=inadimplencia
          </div>
        </div>
      </section>

      {/* Carteira por guardiã */}
      {carteira.breakdown.guardia.length > 0 && (
        <section>
          <SectionTitle>
            Carteira por guardiã · {carteira.breakdown.guardia.length} ativas
          </SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">#</th>
                  <th className="px-3 py-2 text-left">Guardiã</th>
                  <th className="px-3 py-2 text-right">Trilhas</th>
                  <th className="px-3 py-2 text-right">% da base</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {carteira.breakdown.guardia.map((g, i) => {
                  const maxQtd = carteira.breakdown.guardia[0]?.qtd ?? 1
                  const pct = carteira.total > 0 ? (g.qtd / carteira.total) * 100 : 0
                  const w = maxQtd > 0 ? (g.qtd / maxQtd) * 100 : 0
                  return (
                    <tr
                      key={g.guardia_cs_id}
                      className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-3 py-2.5 text-center font-mono text-[11px] text-zinc-600">
                        {String(i + 1).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2.5 text-[12px] text-zinc-300">
                        {g.nome || (
                          <span className="font-mono text-[10px] text-zinc-600">
                            {g.guardia_cs_id.slice(0, 8)}…
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[12.5px] font-semibold tabular-nums text-zinc-100">
                        {g.qtd}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[11px] tabular-nums text-zinc-500">
                        {pct.toFixed(1)}%
                      </td>
                      <td className="w-32 px-3 py-2.5">
                        <div className="h-1 overflow-hidden rounded-full bg-white/[0.04]">
                          <div
                            className={`h-full ${i === 0 ? "bg-emerald-400/80" : "bg-zinc-500/40"}`}
                            style={{ width: `${w}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Checkup-mensal: funil agregado autodeclarado */}
      {checkup && checkup.total_respostas > 0 && (
        <section>
          <SectionTitle>
            Funil mensal autodeclarado · {checkup.total_respostas} respostas no período
          </SectionTitle>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
              <FunnelRow
                label="Leads"
                value={checkup.funil_novos.total_leads}
                max={checkup.funil_novos.total_leads}
                color="cyan"
              />
              <FunnelRow
                label="Agendaram"
                value={checkup.funil_novos.total_agendaram}
                max={checkup.funil_novos.total_leads}
                color="blue"
              />
              <FunnelRow
                label="Compareceram"
                value={checkup.funil_novos.total_compareceram}
                max={checkup.funil_novos.total_leads}
                color="violet"
              />
              <FunnelRow
                label="Vendas"
                value={checkup.funil_novos.total_vendas}
                max={checkup.funil_novos.total_leads}
                color="emerald"
              />
              <div className="mt-3 grid grid-cols-3 gap-3 border-t border-white/[0.04] pt-3 text-[11px]">
                <Stat label="L→Agend" value={`${checkup.funil_novos.taxa_lead_to_agend}%`} />
                <Stat label="Agend→Comp" value={`${checkup.funil_novos.taxa_agend_to_comp}%`} />
                <Stat label="Comp→Venda" value={`${checkup.funil_novos.taxa_comp_to_venda}%`} />
              </div>
            </div>
            <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                Financeiro agregado (trilhas)
              </div>
              <div className="mt-1 grid grid-cols-2 gap-3 text-[12px]">
                <Stat label="Faturamento" value={fmtBRLcompact(checkup.financeiro_agregado.faturamento_total)} />
                <Stat label="Meta" value={fmtBRLcompact(checkup.financeiro_agregado.meta_total)} />
                <Stat
                  label="Atingimento"
                  value={`${checkup.financeiro_agregado.atingimento_pct}%`}
                  emphasis
                />
                <Stat label="Ticket médio" value={fmtBRL(checkup.funil_novos.ticket_medio)} />
                <Stat
                  label="Tráfego"
                  value={fmtBRLcompact(checkup.financeiro_agregado.investimento_trafego_total)}
                />
                <Stat label="CAC" value={fmtBRL(checkup.financeiro_agregado.cac)} />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Comentários NPS recentes */}
      {nps.comentarios.length > 0 && (
        <section>
          <SectionTitle trailing={<SourceBadge source="orbitaforms" />}>Vozes da base — comentários NPS / Checkup</SectionTitle>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {nps.comentarios.slice(0, 8).map((c, i) => (
              <div
                key={i}
                className={`rounded-lg border p-3 text-[12px] ${
                  c.classificacao === "promotora"
                    ? "border-emerald-500/20 bg-emerald-500/[0.03]"
                    : c.classificacao === "detratora"
                      ? "border-rose-500/20 bg-rose-500/[0.03]"
                      : "border-white/[0.06] bg-white/[0.02]"
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-[10px] uppercase tracking-wide text-zinc-500">
                  <span
                    className={
                      c.classificacao === "promotora"
                        ? "text-emerald-300"
                        : c.classificacao === "detratora"
                          ? "text-rose-300"
                          : "text-amber-300"
                    }
                  >
                    {c.classificacao}
                  </span>
                  <span>· {c.score}/10</span>
                  {c.nome && <span className="text-zinc-600">· {c.nome}</span>}
                  {c.produto && <span className="text-zinc-700">· {c.produto}</span>}
                </div>
                <p className="text-zinc-300">{c.sugestao || c.maior_desafio}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

// ───── TAB: Saúde da Carteira ─────
function SaudeTab({
  engajamento,
  csat,
  nps,
}: {
  carteira: CarteiraResp | null
  engajamento: EngajamentoResp | null
  csat: CsatResp | null
  nps: NpsResp | null
}) {
  if (!engajamento || !csat) return <Loading />

  const dimsForChart = engajamento.dimensoes.map((d) => ({
    name: d.dimensao,
    value: d.media,
  }))

  return (
    <div className="space-y-8">
      {/* Cards de risco */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <RiskCard
          tier="Crítico"
          tierColor="rose"
          count={engajamento.distribuicao_risco.critico}
          total={engajamento.mentees_avaliadas}
          rangeLabel="0–30"
        />
        <RiskCard
          tier="Atenção"
          tierColor="amber"
          count={engajamento.distribuicao_risco.atencao}
          total={engajamento.mentees_avaliadas}
          rangeLabel="31–50"
        />
        <RiskCard
          tier="Médio"
          tierColor="blue"
          count={engajamento.distribuicao_risco.medio}
          total={engajamento.mentees_avaliadas}
          rangeLabel="51–70"
        />
        <RiskCard
          tier="Saudável"
          tierColor="emerald"
          count={engajamento.distribuicao_risco.saudavel}
          total={engajamento.mentees_avaliadas}
          rangeLabel="71–100"
        />
      </section>

      {/* Health score — dimensões + calls */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>Saúde por dimensão · médias 0-100</SectionTitle>
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
            <ChatChart
              spec={{
                type: "horizontal_bar",
                data: dimsForChart,
                format: "number",
                accent: "emerald",
              }}
            />
            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              {engajamento.dimensoes.map((d) => (
                <div
                  key={d.dimensao}
                  className="flex items-center justify-between border-b border-white/[0.04] py-1.5 last:border-0"
                >
                  <span className="text-zinc-400">{d.dimensao}</span>
                  <span
                    className={`tabular-nums ${
                      d.media >= 60
                        ? "text-emerald-300"
                        : d.media >= 40
                          ? "text-amber-300"
                          : "text-rose-300"
                    }`}
                  >
                    {d.media.toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div>
          <SectionTitle>Calls de acompanhamento</SectionTitle>
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
            <div className="grid grid-cols-2 gap-3 text-[12px]">
              <Stat
                label="Com call 7d"
                value={`${engajamento.calls.com_call_7d} (${
                  engajamento.base_ativa > 0
                    ? ((engajamento.calls.com_call_7d / engajamento.base_ativa) * 100).toFixed(0)
                    : 0
                }%)`}
              />
              <Stat
                label="Com call 30d"
                value={`${engajamento.calls.com_call_30d} (${engajamento.calls.pct_com_call_30d}%)`}
              />
              <Stat
                label="Sem call"
                value={`${engajamento.calls.sem_call} (${engajamento.calls.pct_sem_call}%)`}
                emphasis
              />
              <Stat
                label="Base avaliada"
                value={`${engajamento.mentees_avaliadas} / ${engajamento.base_ativa}`}
              />
            </div>
            <div className="mt-4 border-t border-white/[0.04] pt-3 text-[11px] text-zinc-500">
              Trilhas sem call há 30+ dias representam risco direto de churn — priorize agendamento.
            </div>
          </div>

          {/* CSAT pós-call detalhe */}
          <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
            <div className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              CSAT pós-call · pontos fracos (média 1-5)
            </div>
            <div className="space-y-2">
              {csat.acompanhamento.alltime.por_campo.slice(0, 4).map((c) => (
                <div key={c.campo} className="flex items-center justify-between text-[12px]">
                  <span className="text-zinc-400">
                    {c.campo.replace(/^nota_/, "").replace(/_/g, " ")}
                  </span>
                  <span
                    className={`tabular-nums ${
                      c.media >= 4.7
                        ? "text-emerald-300"
                        : c.media >= 4.4
                          ? "text-amber-300"
                          : "text-rose-300"
                    }`}
                  >
                    {c.media} <span className="text-zinc-600">· n={c.n}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Trilhas em risco crítico */}
      {engajamento.em_risco_critico.length > 0 && (
        <section>
          <SectionTitle>Trilhas em risco crítico · score ≤ 30</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Trilha</th>
                  <th className="px-3 py-2 text-left">Produto</th>
                  <th className="px-3 py-2 text-right">Score</th>
                  <th className="px-3 py-2 text-right">Última call</th>
                </tr>
              </thead>
              <tbody>
                {engajamento.em_risco_critico.slice(0, 15).map((m) => (
                  <tr
                    key={m.mentee_id}
                    className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                  >
                    <td className="px-3 py-2 text-[12px] text-zinc-300">{m.nome || "—"}</td>
                    <td className="px-3 py-2 text-[12px] text-zinc-500">{m.produto || "—"}</td>
                    <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-rose-300">
                      {m.score}
                    </td>
                    <td className="px-3 py-2 text-right text-[11px] tabular-nums text-zinc-500">
                      {m.dias_sem_call !== null ? (
                        `${m.dias_sem_call}d`
                      ) : (
                        <span className="text-rose-400">nunca</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Onboarding CSAT — só se houver respostas */}
      {csat.onboarding.alltime.respostas_validas > 0 && (
        <section>
          <SectionTitle>
            CSAT Onboarding · {csat.onboarding.alltime.respostas_validas} respostas
          </SectionTitle>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <Stat label="Média" value={csat.onboarding.alltime.media.toFixed(2)} emphasis />
            <Stat
              label="% Satisfeitas (≥4)"
              value={`${csat.onboarding.alltime.pct_satisfeitas}%`}
            />
            <Stat
              label="% Insatisfeitas (≤2)"
              value={`${csat.onboarding.alltime.pct_insatisfeitas}%`}
            />
            <Stat
              label="Pior dim"
              value={
                csat.onboarding.alltime.por_campo[0]?.campo
                  ?.replace(/^nota_/, "")
                  .replace(/_/g, " ") || "—"
              }
            />
          </div>
        </section>
      )}

      {/* NPS detratoras */}
      {nps && nps.comentarios.filter((c) => c.classificacao === "detratora").length > 0 && (
        <section>
          <SectionTitle>Detratoras recentes (foco de retenção)</SectionTitle>
          <div className="space-y-2">
            {nps.comentarios
              .filter((c) => c.classificacao === "detratora")
              .slice(0, 5)
              .map((c, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-rose-500/20 bg-rose-500/[0.03] p-3 text-[12px]"
                >
                  <div className="mb-1 flex items-center gap-2 text-[10px] uppercase tracking-wide text-zinc-500">
                    <span className="text-rose-300">{c.score}/10</span>
                    {c.nome && <span className="text-zinc-400">· {c.nome}</span>}
                    {c.produto && <span className="text-zinc-600">· {c.produto}</span>}
                  </div>
                  <p className="text-zinc-300">
                    {c.sugestao || c.maior_desafio || "(sem comentário)"}
                  </p>
                </div>
              ))}
          </div>
        </section>
      )}
    </div>
  )
}

// ───── TAB: Alertas operacionais ─────
function AlertasTab({ alertas }: { alertas: AlertasResp | null }) {
  const [filtroTipo, setFiltroTipo] = useState<string | null>(null)
  const [filtroSev, setFiltroSev] = useState<string | null>(null)

  if (!alertas) return <Loading />

  const k = alertas.kpis

  const listaFiltrada = alertas.lista.filter((a) => {
    if (filtroTipo && a.type !== filtroTipo) return false
    if (filtroSev && a.severity !== filtroSev) return false
    return true
  })

  return (
    <div className="space-y-8">
      {/* KPIs */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard
          icon={AlertTriangle}
          accent="rose"
          label="Alertas abertos"
          value={k.total_abertos.toLocaleString("pt-BR")}
          sub={
            <span className="text-zinc-500">
              {k.por_severidade.alta} alta · {k.por_severidade.media} média ·{" "}
              {k.por_severidade.info} info
            </span>
          }
        />
        <KpiCard
          icon={Users}
          accent="amber"
          label="Trilhas afetadas"
          value={k.trilhas_afetadas.toLocaleString("pt-BR")}
          sub={
            <span className="text-zinc-500">
              {k.cs_envolvidas} guardiãs · {k.tipos_distintos} tipos
            </span>
          }
        />
        <KpiCard
          icon={CalendarClock}
          accent={k.idade_media_dias > 14 ? "rose" : "blue"}
          label="Idade média"
          value={`${k.idade_media_dias}d`}
          sub={
            <span className="text-zinc-500">
              mais antigo {k.mais_antigo_dias}d · {k.abertos_mais_30d} {">"} 30d
            </span>
          }
        />
        <KpiCard
          icon={TrendingDown}
          accent="violet"
          label="Tipo dominante"
          value={alertas.por_tipo[0]?.type ?? "—"}
          sub={
            <span className="text-zinc-500">
              {alertas.por_tipo[0]?.qtd ?? 0} casos · {alertas.por_tipo[0]?.idade_media ?? 0}d médio
            </span>
          }
        />
      </section>

      {/* Por tipo + Por guardia (lado a lado) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>Alertas por tipo</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Tipo</th>
                  <th className="px-3 py-2 text-right">Qtd</th>
                  <th className="px-3 py-2 text-right">Idade</th>
                  <th className="px-3 py-2 text-right">Sev.</th>
                </tr>
              </thead>
              <tbody>
                {alertas.por_tipo.map((t) => {
                  const active = filtroTipo === t.type
                  return (
                    <tr
                      key={t.type}
                      onClick={() => setFiltroTipo(active ? null : t.type)}
                      className={`cursor-pointer border-b border-white/[0.04] last:border-0 ${
                        active ? "bg-emerald-500/[0.08]" : "hover:bg-white/[0.02]"
                      }`}
                    >
                      <td className="px-3 py-2 text-[12px] text-zinc-300">{t.type}</td>
                      <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-zinc-100">
                        {t.qtd}
                      </td>
                      <td className="px-3 py-2 text-right text-[11px] tabular-nums text-zinc-500">
                        {t.idade_media}d
                      </td>
                      <td className="px-3 py-2 text-right">
                        <SevBadge sev={t.severidade_topo} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px] text-zinc-600">
            Clique num tipo pra filtrar a lista abaixo.
          </p>
        </div>

        <div>
          <SectionTitle>Carga operacional por guardiã</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Guardiã</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2 text-right">Alta</th>
                  <th className="px-3 py-2 text-right">Carga</th>
                </tr>
              </thead>
              <tbody>
                {alertas.por_guardia.map((g) => {
                  const max = alertas.por_guardia[0]?.total ?? 1
                  const w = (g.total / max) * 100
                  return (
                    <tr
                      key={g.cs_id}
                      className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-3 py-2 text-[12px] text-zinc-300">
                        {g.nome || (
                          <span className="font-mono text-[10px] text-zinc-600">
                            {g.cs_id.slice(0, 8)}…
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-zinc-100">
                        {g.total}
                      </td>
                      <td className="px-3 py-2 text-right text-[11px] tabular-nums text-rose-300">
                        {g.por_severidade.alta}
                      </td>
                      <td className="w-24 px-3 py-2">
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.04]">
                          <div
                            className="h-full bg-rose-400/60"
                            style={{ width: `${w}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Top trilhas prioritárias */}
      {alertas.trilhas_prioritarias.length > 0 && (
        <section>
          <SectionTitle>
            Top trilhas prioritárias · 2+ alertas em aberto
          </SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Trilha</th>
                  <th className="px-3 py-2 text-left">Produto</th>
                  <th className="px-3 py-2 text-left">Guardiã</th>
                  <th className="px-3 py-2 text-right">Alertas</th>
                  <th className="px-3 py-2 text-left">Tipos abertos</th>
                </tr>
              </thead>
              <tbody>
                {alertas.trilhas_prioritarias.slice(0, 20).map((m) => (
                  <tr
                    key={m.mentee_id}
                    className={`border-b border-white/[0.04] last:border-0 ${
                      m.tem_alta ? "bg-rose-500/[0.02]" : "hover:bg-white/[0.02]"
                    }`}
                  >
                    <td className="px-3 py-2 text-[12px] text-zinc-200">
                      {m.nome || "—"}
                    </td>
                    <td className="px-3 py-2 text-[12px] text-zinc-500">
                      {m.produto || "—"}
                    </td>
                    <td className="px-3 py-2 text-[12px] text-zinc-500">
                      {m.guardia_nome || "—"}
                    </td>
                    <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums">
                      <span className={m.tem_alta ? "text-rose-300" : "text-zinc-100"}>
                        {m.qtd_alertas}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {m.tipos.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] text-zinc-400"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Lista priorizada com filtros */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Lista priorizada · {listaFiltrada.length} de {alertas.lista.length}
          </h2>
          <div className="flex items-center gap-2">
            {(filtroTipo || filtroSev) && (
              <button
                onClick={() => {
                  setFiltroTipo(null)
                  setFiltroSev(null)
                }}
                className="text-[10px] text-zinc-500 underline hover:text-zinc-300"
              >
                limpar filtros
              </button>
            )}
            <select
              value={filtroSev ?? ""}
              onChange={(e) => setFiltroSev(e.target.value || null)}
              className="h-6 rounded border border-white/[0.08] bg-white/[0.02] px-2 text-[10px] text-zinc-300 outline-none transition-colors hover:border-white/[0.16] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <option value="" className="bg-zinc-900">Severidade: todas</option>
              <option value="alta" className="bg-zinc-900">Alta</option>
              <option value="media" className="bg-zinc-900">Média</option>
              <option value="info" className="bg-zinc-900">Info</option>
            </select>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-white/[0.06]">
          <table className="w-full">
            <thead className="border-b border-white/[0.06] bg-white/[0.02]">
              <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-2 text-left">Sev.</th>
                <th className="px-3 py-2 text-left">Tipo</th>
                <th className="px-3 py-2 text-left">Trilha</th>
                <th className="px-3 py-2 text-left">Guardiã</th>
                <th className="px-3 py-2 text-right">Idade</th>
              </tr>
            </thead>
            <tbody>
              {listaFiltrada.slice(0, 60).map((a) => (
                <tr
                  key={a.id}
                  className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                >
                  <td className="px-3 py-2">
                    <SevBadge sev={a.severity} />
                  </td>
                  <td className="px-3 py-2 text-[11.5px] text-zinc-300">{a.type}</td>
                  <td className="px-3 py-2 text-[12px] text-zinc-300">
                    {a.mentee_nome || "—"}
                    {a.mentee_produto && (
                      <span className="ml-1.5 text-[10px] text-zinc-600">
                        · {a.mentee_produto}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-[11.5px] text-zinc-500">
                    {a.cs_nome || "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-[11px] tabular-nums text-zinc-500">
                    {a.idade_dias}d
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function SevBadge({ sev }: { sev: string }) {
  const cls =
    sev === "alta"
      ? "bg-rose-500/15 text-rose-300"
      : sev === "media"
        ? "bg-amber-500/15 text-amber-300"
        : sev === "info"
          ? "bg-blue-500/15 text-blue-300"
          : "bg-zinc-500/15 text-zinc-400"
  return (
    <span className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${cls}`}>
      {sev}
    </span>
  )
}

// ───── TAB: Guardiãs ─────
function GuardiasTab({ guardias }: { guardias: GuardiasResp | null }) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [sortBy, setSortBy] = useState<
    "score_geral" | "saude" | "engajamento" | "satisfacao" | "retencao" | "evolucao" | "carteira"
  >("score_geral")

  if (!guardias) return <Loading />

  const { benchmark, guardias: list } = guardias

  const sorted = [...list].sort((a, b) => {
    switch (sortBy) {
      case "carteira":
        return b.carteira.total - a.carteira.total
      case "saude":
        return b.saude.eixo - a.saude.eixo
      case "engajamento":
        return b.engajamento.eixo - a.engajamento.eixo
      case "satisfacao":
        return b.satisfacao.eixo - a.satisfacao.eixo
      case "retencao":
        return b.retencao.eixo - a.retencao.eixo
      case "evolucao":
        return b.evolucao.eixo - a.evolucao.eixo
      default:
        return b.score_geral - a.score_geral
    }
  })

  return (
    <div className="space-y-8">
      {/* Hero — KPIs do time */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard
          icon={Users}
          accent="emerald"
          label="Guardiãs"
          value={String(benchmark.total_guardias)}
          sub={
            <span className="text-zinc-500">
              {benchmark.carteira_ativa_total} trilhas ativas
            </span>
          }
        />
        <KpiCard
          icon={Heart}
          accent="emerald"
          label="Score médio do time"
          value={benchmark.score_geral.media.toFixed(1)}
          sub={
            <span className="text-zinc-500">
              mediana {benchmark.score_geral.mediana} · max {benchmark.score_geral.max}
            </span>
          }
        />
        <KpiCard
          icon={Smile}
          accent={benchmark.satisfacao.media >= 70 ? "emerald" : "amber"}
          label="Satisfação média (NPS+CSAT)"
          value={benchmark.satisfacao.media.toFixed(0)}
          sub={
            <span className="text-zinc-500">
              dispersão {benchmark.satisfacao.min} → {benchmark.satisfacao.max}
            </span>
          }
        />
        <KpiCard
          icon={TrendingDown}
          accent={benchmark.retencao.media >= 70 ? "emerald" : "amber"}
          label="Retenção média"
          value={benchmark.retencao.media.toFixed(0)}
          sub={
            <span className="text-zinc-500">
              dispersão {benchmark.retencao.min} → {benchmark.retencao.max}
            </span>
          }
        />
      </section>

      {/* Top vs Bottom — comparação direta */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>🏆 Top 3 do ranking</SectionTitle>
          <div className="space-y-2">
            {benchmark.top.map((g, i) => (
              <PodiumCard
                key={g.cs_id}
                rank={i + 1}
                nome={g.nome}
                score={g.score}
                vsAvg={g.score - benchmark.score_geral.media}
                tone="up"
              />
            ))}
          </div>
        </div>
        <div>
          <SectionTitle>⚠ Bottom 3 — atenção</SectionTitle>
          <div className="space-y-2">
            {benchmark.bottom.map((g, i) => (
              <PodiumCard
                key={g.cs_id}
                rank={benchmark.total_guardias - i}
                nome={g.nome}
                score={g.score}
                vsAvg={g.score - benchmark.score_geral.media}
                tone="down"
              />
            ))}
          </div>
        </div>
      </section>

      {/* Benchmark por eixo */}
      <section>
        <SectionTitle>Benchmark por eixo · time inteiro</SectionTitle>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
          <EixoStat label="Saúde" weight="25%" stats={benchmark.saude} accent="emerald" />
          <EixoStat label="Engajamento" weight="20%" stats={benchmark.engajamento} accent="cyan" />
          <EixoStat label="Satisfação" weight="25%" stats={benchmark.satisfacao} accent="violet" />
          <EixoStat label="Retenção" weight="20%" stats={benchmark.retencao} accent="amber" />
          <EixoStat label="Evolução" weight="10%" stats={benchmark.evolucao} accent="blue" />
        </div>
      </section>

      {/* Ranking completo */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Ranking · {sorted.length} guardiãs
          </h2>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-6 rounded border border-white/[0.08] bg-white/[0.02] px-2 text-[10px] text-zinc-300 outline-none transition-colors hover:border-white/[0.16] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="score_geral" className="bg-zinc-900">Ordenar por: Score geral</option>
            <option value="carteira" className="bg-zinc-900">Carteira (tamanho)</option>
            <option value="saude" className="bg-zinc-900">Saúde</option>
            <option value="engajamento" className="bg-zinc-900">Engajamento</option>
            <option value="satisfacao" className="bg-zinc-900">Satisfação</option>
            <option value="retencao" className="bg-zinc-900">Retenção</option>
            <option value="evolucao" className="bg-zinc-900">Evolução</option>
          </select>
        </div>
        <div className="overflow-hidden rounded-xl border border-white/[0.06]">
          <table className="w-full">
            <thead className="border-b border-white/[0.06] bg-white/[0.02]">
              <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-2 text-left">#</th>
                <th className="px-3 py-2 text-left">Guardiã</th>
                <th className="px-3 py-2 text-right">Carteira</th>
                <th className="px-3 py-2 text-right" title="Alertas abertos">Alert.</th>
                <th className="px-3 py-2 text-right">Score</th>
                <th className="px-3 py-2 text-center">Saúde</th>
                <th className="px-3 py-2 text-center">Engaj.</th>
                <th className="px-3 py-2 text-center">Satisf.</th>
                <th className="px-3 py-2 text-center">Reten.</th>
                <th className="px-3 py-2 text-center">Evol.</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((g, idx) => {
                const isOpen = expandedId === g.cs_id
                const tone =
                  g.score_geral >= benchmark.score_geral.media + 5
                    ? "emerald"
                    : g.score_geral <= benchmark.score_geral.media - 5
                      ? "rose"
                      : "zinc"
                return (
                  <Fragment key={g.cs_id}>
                    <tr
                      onClick={() => setExpandedId(isOpen ? null : g.cs_id)}
                      className="cursor-pointer border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-3 py-2.5 text-center font-mono text-[11px] text-zinc-600">
                        {String(idx + 1).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2.5 text-[12px] text-zinc-200">
                        {g.nome || (
                          <span className="font-mono text-[10px] text-zinc-600">
                            {g.cs_id.slice(0, 8)}…
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[12px] tabular-nums text-zinc-400">
                        {g.carteira.total}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right text-[11.5px] tabular-nums ${
                          g.operacional.alertas_abertos > 100
                            ? "text-rose-300 font-semibold"
                            : g.operacional.alertas_abertos > 50
                              ? "text-amber-300"
                              : "text-zinc-400"
                        }`}
                        title={`${g.operacional.alertas_alta} alta · ${g.operacional.alertas_por_mentee}/mentee`}
                      >
                        {g.operacional.alertas_abertos}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right text-[13px] font-bold tabular-nums ${
                          tone === "emerald"
                            ? "text-emerald-300"
                            : tone === "rose"
                              ? "text-rose-300"
                              : "text-zinc-100"
                        }`}
                      >
                        {g.score_geral.toFixed(1)}
                      </td>
                      <EixoCell value={g.saude.eixo} />
                      <EixoCell value={g.engajamento.eixo} />
                      <EixoCell value={g.satisfacao.eixo} />
                      <EixoCell value={g.retencao.eixo} />
                      <EixoCell value={g.evolucao.eixo} />
                      <td className="px-3 py-2.5 text-right text-[11px] text-zinc-600">
                        {isOpen ? "▼" : "▶"}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-white/[0.015]">
                        <td colSpan={11} className="px-5 py-5">
                          <GuardiaDetail g={g} benchmark={benchmark} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-zinc-600">
          Clique numa linha pra ver detalhamento (Δ vs média do time em cada eixo, drivers do score, e amostras).
        </p>
      </section>

      <div className="rounded-md border border-white/[0.06] bg-white/[0.01] p-4 text-[11px] leading-relaxed text-zinc-500">
        <span className="font-semibold text-zinc-400">Como o score é calculado:</span>{" "}
        média ponderada normalizada 0-100 com 5 eixos —
        <span className="text-emerald-300"> Saúde 25%</span> (health score médio da carteira),
        <span className="text-cyan-300"> Engajamento 20%</span> (% trilhas com call &lt;30d),
        <span className="text-violet-300"> Satisfação 25%</span> (CSAT pós-call + NPS),
        <span className="text-amber-300"> Retenção 20%</span> (taxa de renovação + 1-churn),
        <span className="text-blue-300"> Evolução 10%</span> (% atingimento de meta autodeclarado no check-up mensal).
      </div>
    </div>
  )
}

function PodiumCard({
  rank,
  nome,
  score,
  vsAvg,
  tone,
}: {
  rank: number
  nome: string | null
  score: number
  vsAvg: number
  tone: "up" | "down"
}) {
  const borderColor =
    tone === "up" ? "border-emerald-500/20" : "border-rose-500/20"
  const bg = tone === "up" ? "bg-emerald-500/[0.03]" : "bg-rose-500/[0.03]"
  return (
    <div className={`flex items-center gap-3 rounded-xl border ${borderColor} ${bg} p-3`}>
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.04] text-[13px] font-bold tabular-nums text-zinc-200">
        #{rank}
      </div>
      <div className="flex-1">
        <div className="text-[12.5px] font-semibold text-zinc-100">
          {nome || "(sem nome)"}
        </div>
        <div className="text-[11px] tabular-nums text-zinc-500">
          {vsAvg >= 0 ? "+" : ""}
          {vsAvg.toFixed(1)} vs média do time
        </div>
      </div>
      <div
        className={`text-[20px] font-bold tabular-nums ${
          tone === "up" ? "text-emerald-300" : "text-rose-300"
        }`}
      >
        {score.toFixed(1)}
      </div>
    </div>
  )
}

function EixoStat({
  label,
  weight,
  stats,
  accent,
}: {
  label: string
  weight: string
  stats: EixoStats
  accent: "emerald" | "cyan" | "violet" | "amber" | "blue"
}) {
  const rgb = {
    emerald: "16, 185, 129",
    cyan: "34, 211, 238",
    violet: "168, 85, 247",
    amber: "245, 158, 11",
    blue: "59, 130, 246",
  }[accent]
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
        <span style={{ color: `rgb(${rgb})` }}>{label}</span>
        <span className="text-zinc-700">{weight}</span>
      </div>
      <div className="mt-2 text-[18px] font-bold tabular-nums text-zinc-100">
        {stats.media.toFixed(1)}
      </div>
      <div className="mt-1 text-[10px] tabular-nums text-zinc-500">
        med {stats.mediana} · {stats.min}-{stats.max}
      </div>
    </div>
  )
}

function EixoCell({ value }: { value: number }) {
  const color =
    value >= 75
      ? "text-emerald-300"
      : value >= 50
        ? "text-zinc-200"
        : value >= 25
          ? "text-amber-300"
          : "text-rose-300"
  return (
    <td className="px-3 py-2.5 text-center text-[11.5px] tabular-nums">
      <span className={color}>{value.toFixed(0)}</span>
    </td>
  )
}

function GuardiaDetail({
  g,
  benchmark,
}: {
  g: GuardiaScored
  benchmark: GuardiasResp["benchmark"]
}) {
  const eixos = [
    { label: "Saúde", value: g.saude.eixo, avg: benchmark.saude.media, weight: 0.25, n: g.saude.n },
    {
      label: "Engajamento",
      value: g.engajamento.eixo,
      avg: benchmark.engajamento.media,
      weight: 0.2,
      n: g.carteira.total,
    },
    {
      label: "Satisfação",
      value: g.satisfacao.eixo,
      avg: benchmark.satisfacao.media,
      weight: 0.25,
      n: g.satisfacao.csat_acomp_n + g.satisfacao.nps_n,
    },
    {
      label: "Retenção",
      value: g.retencao.eixo,
      avg: benchmark.retencao.media,
      weight: 0.2,
      n: g.retencao.renov_total,
    },
    {
      label: "Evolução",
      value: g.evolucao.eixo,
      avg: benchmark.evolucao.media,
      weight: 0.1,
      n: g.evolucao.atingimento_n + g.evolucao.crescimento_n,
    },
  ]

  return (
    <div className="space-y-5">
      {/* Carteira detalhada */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <DetailStat label="Carteira ativa" value={String(g.carteira.total)} />
        <DetailStat label="Acompanhamento puro" value={String(g.carteira.acompanhamento)} />
        <DetailStat
          label="Auroras / Mentorias"
          value={`${g.carteira.auroras} / ${g.carteira.mentorias}`}
        />
        <DetailStat
          label="Churn histórico"
          value={String(g.carteira.churn_total)}
          tone={g.carteira.churn_total > 50 ? "rose" : undefined}
        />
      </div>

      {/* Comparação por eixo */}
      <div>
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-500">
          Drivers do score · Δ vs média do time
        </div>
        <div className="space-y-2">
          {eixos.map((e) => {
            const delta = e.value - e.avg
            const pct = Math.min(100, Math.max(0, e.value))
            const avgPct = Math.min(100, Math.max(0, e.avg))
            return (
              <div key={e.label} className="text-[12px]">
                <div className="flex items-baseline justify-between">
                  <span className="text-zinc-300">
                    {e.label}{" "}
                    <span className="text-[10px] text-zinc-600">peso {(e.weight * 100).toFixed(0)}%</span>
                  </span>
                  <span className="tabular-nums text-zinc-500">
                    <span className="font-semibold text-zinc-200">{e.value.toFixed(1)}</span>{" "}
                    <span
                      className={
                        delta > 3
                          ? "text-emerald-300"
                          : delta < -3
                            ? "text-rose-300"
                            : "text-zinc-500"
                      }
                    >
                      ({delta >= 0 ? "+" : ""}
                      {delta.toFixed(1)})
                    </span>
                    <span className="ml-2 text-zinc-600">n={e.n}</span>
                  </span>
                </div>
                <div className="relative mt-1 h-2 overflow-hidden rounded-full bg-white/[0.04]">
                  <div
                    className={`h-full ${
                      delta > 0 ? "bg-emerald-400/60" : "bg-rose-400/60"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                  <div
                    className="absolute top-0 h-full w-px bg-zinc-300/60"
                    style={{ left: `${avgPct}%` }}
                    title={`média ${e.avg}`}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Mini-stats por dimensão */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 text-[11px]">
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">Calls</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            7d: {g.engajamento.com_call_7d} · 30d: {g.engajamento.com_call_30d} · sem: {g.engajamento.sem_call}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">CSAT pós-call</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            {g.satisfacao.csat_acomp_media !== null
              ? `${g.satisfacao.csat_acomp_media}/5 (n=${g.satisfacao.csat_acomp_n})`
              : "sem amostra"}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">CSAT onboarding</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            {g.satisfacao.csat_onb_media !== null
              ? `${g.satisfacao.csat_onb_media}/5 (n=${g.satisfacao.csat_onb_n})`
              : "sem amostra"}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">NPS</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            {g.satisfacao.nps_score !== null
              ? `${g.satisfacao.nps_score} (n=${g.satisfacao.nps_n})`
              : "sem amostra"}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">Renovações</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            {g.retencao.renov_completa}/{g.retencao.renov_total} completas
            {g.retencao.taxa_renov !== null && ` · ${g.retencao.taxa_renov}%`}
            {g.retencao.ascensoes > 0 && ` · ${g.retencao.ascensoes} ascensões`}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">
            Evolução (revenue_records)
          </div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            {g.evolucao.atingimento_medio !== null
              ? `${g.evolucao.atingimento_medio}% atingimento (n=${g.evolucao.atingimento_n})`
              : "sem cadastros"}
            {g.evolucao.crescimento_medio !== null && (
              <>
                {" "}·{" "}
                <span
                  className={
                    g.evolucao.crescimento_medio > 0
                      ? "text-emerald-300"
                      : g.evolucao.crescimento_medio < 0
                        ? "text-rose-300"
                        : ""
                  }
                >
                  {g.evolucao.crescimento_medio >= 0 ? "+" : ""}
                  {g.evolucao.crescimento_medio}% cresc.
                </span>
              </>
            )}
            <span className="ml-1 text-[10px] text-zinc-500">
              · {g.evolucao.pct_cadastro_60d}% cadastrou 60d
            </span>
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">Alertas abertos</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            <span
              className={
                g.operacional.alertas_abertos > 100
                  ? "text-rose-300 font-semibold"
                  : g.operacional.alertas_abertos > 50
                    ? "text-amber-300"
                    : ""
              }
            >
              {g.operacional.alertas_abertos}
            </span>{" "}
            <span className="text-zinc-600">({g.operacional.alertas_alta} alta)</span>
            {g.operacional.inadimplentes > 0 && (
              <span className="ml-1 text-rose-300">
                · {g.operacional.inadimplentes} inadim.
              </span>
            )}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">
            Tier (cs_assignments)
          </div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            top {g.carteira.tier_top} · med {g.carteira.tier_mediano} · ent {g.carteira.tier_entrada}
          </div>
        </div>
        <div className="rounded-md border border-white/[0.04] p-2.5">
          <div className="text-[9px] uppercase tracking-wide text-zinc-500">Streak médio</div>
          <div className="mt-0.5 tabular-nums text-zinc-300">
            {g.engajamento.streak_medio}{" "}
            <span className="text-zinc-600">meses (n={g.engajamento.streak_n})</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function DetailStat({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: "rose" | "emerald"
}) {
  const c =
    tone === "rose" ? "text-rose-300" : tone === "emerald" ? "text-emerald-300" : "text-zinc-100"
  return (
    <div className="rounded-md border border-white/[0.04] p-2.5">
      <div className="text-[9px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-0.5 text-[14px] font-bold tabular-nums ${c}`}>{value}</div>
    </div>
  )
}

// ───── TAB: Vozes da Base ─────
function VozesTab({
  vozes,
  loading,
  onReload,
}: {
  vozes: VozesResp | null
  loading: boolean
  onReload: () => void
}) {
  if (loading && !vozes) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-6 text-[12.5px] text-zinc-400">
          <div className="flex items-center gap-3">
            <RefreshCw className="h-4 w-4 animate-spin text-emerald-400" />
            Sintetizando vozes da base com Claude Opus 4.7 — leva ~20-40s.
          </div>
        </div>
        <div className="h-32 animate-pulse rounded-xl bg-white/[0.02]" />
        <div className="h-48 animate-pulse rounded-xl bg-white/[0.02]" />
      </div>
    )
  }
  if (!vozes) return <Loading />

  if (vozes.sintese_erro) {
    return (
      <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-4 text-[12.5px] text-rose-200">
        <div className="mb-2 font-semibold">Falha ao sintetizar vozes</div>
        <div className="text-rose-300">{vozes.sintese_erro}</div>
        <button
          onClick={onReload}
          className="mt-3 rounded border border-rose-500/40 px-3 py-1 text-[11px] hover:bg-rose-500/10"
        >
          Tentar novamente
        </button>
      </div>
    )
  }

  const sintese = vozes.sintese
  if (!sintese) {
    return (
      <div className="rounded-md border border-zinc-700 bg-zinc-900/40 p-4 text-[12.5px] text-zinc-400">
        Síntese indisponível. {vozes.stats.total_comentarios} comentários no período.
      </div>
    )
  }

  const ordemPrio = { alta: 0, media: 1, baixa: 2 }
  const topicosOrdenados = [...sintese.topicos].sort(
    (a, b) => ordemPrio[a.prioridade] - ordemPrio[b.prioridade],
  )

  return (
    <div className="space-y-8">
      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard
          icon={MessageCircle}
          accent="emerald"
          label="Comentários no período"
          value={vozes.stats.total_comentarios.toLocaleString("pt-BR")}
          sub={
            <span className="text-zinc-500">
              {vozes.stats.por_source.checkup} checkup · {vozes.stats.por_source.nps} NPS ·{" "}
              {vozes.stats.por_source.csat_acompanhamento +
                vozes.stats.por_source.csat_onboarding}{" "}
              CSAT
            </span>
          }
        />
        <KpiCard
          icon={ThumbsUp}
          accent="emerald"
          label="Promotoras"
          value={String(vozes.stats.por_classificacao.promotora)}
          sub={
            <span className="text-zinc-500">
              {pctOf(vozes.stats.por_classificacao.promotora, vozes.stats.total_comentarios)}% do total
            </span>
          }
        />
        <KpiCard
          icon={ThumbsDown}
          accent="rose"
          label="Detratoras"
          value={String(vozes.stats.por_classificacao.detratora)}
          sub={
            <span className="text-zinc-500">
              {pctOf(vozes.stats.por_classificacao.detratora, vozes.stats.total_comentarios)}% — foco de retenção
            </span>
          }
        />
        <KpiCard
          icon={AlertTriangle}
          accent="amber"
          label="Passivas"
          value={String(vozes.stats.por_classificacao.passiva)}
          sub={
            <span className="text-zinc-500">
              {pctOf(vozes.stats.por_classificacao.passiva, vozes.stats.total_comentarios)}% — risco de virar detratora
            </span>
          }
        />
      </section>

      {/* Resumo executivo */}
      <section>
        <SectionTitle>Resumo executivo</SectionTitle>
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.03] p-5 text-[13px] leading-relaxed text-zinc-200">
          {sintese.resumo_executivo}
        </div>
      </section>

      {/* Tópicos */}
      <section>
        <SectionTitle>
          Tópicos pra decisão · {topicosOrdenados.length} extraídos
        </SectionTitle>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {topicosOrdenados.map((t, i) => (
            <TopicoCard key={i} topico={t} />
          ))}
        </div>
      </section>

      {/* Footer com link de reload */}
      <div className="flex justify-end border-t border-white/[0.04] pt-4 text-[11px] text-zinc-600">
        <button
          onClick={onReload}
          disabled={loading}
          className="inline-flex items-center gap-1.5 transition-colors hover:text-zinc-300 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          Re-sintetizar
        </button>
      </div>
    </div>
  )
}

function TopicoCard({
  topico,
}: {
  topico: {
    titulo: string
    descricao: string
    tipo: "risco" | "elogio" | "oportunidade"
    prioridade: "alta" | "media" | "baixa"
    acao_sugerida: string
  }
}) {
  const tipoColor =
    topico.tipo === "risco"
      ? "rose"
      : topico.tipo === "elogio"
        ? "emerald"
        : "cyan"
  const rgb = {
    rose: "244, 63, 94",
    emerald: "16, 185, 129",
    cyan: "34, 211, 238",
  }[tipoColor]
  const prioBadge = {
    alta: "bg-rose-500/15 text-rose-300",
    media: "bg-amber-500/15 text-amber-300",
    baixa: "bg-zinc-500/15 text-zinc-400",
  }[topico.prioridade]

  return (
    <div
      className="rounded-xl border bg-white/[0.02] p-4"
      style={{ borderColor: `rgba(${rgb}, 0.2)` }}
    >
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${prioBadge}`}
        >
          {topico.prioridade}
        </span>
        <span
          className="text-[9px] font-semibold uppercase tracking-[0.15em]"
          style={{ color: `rgb(${rgb})` }}
        >
          {topico.tipo}
        </span>
      </div>
      <h3 className="mb-2 text-[14px] font-semibold tracking-tight text-zinc-100">
        {topico.titulo}
      </h3>
      <p className="text-[12.5px] leading-relaxed text-zinc-400">{topico.descricao}</p>
      <div className="mt-3 rounded-md border-l-2 border-emerald-400/50 bg-white/[0.02] px-3 py-2 text-[12px] text-zinc-300">
        <span className="text-[9px] font-semibold uppercase tracking-wider text-emerald-400">
          Ação sugerida
        </span>
        <div className="mt-0.5">{topico.acao_sugerida}</div>
      </div>
    </div>
  )
}

function pctOf(part: number, total: number): string {
  if (total === 0) return "0"
  return ((part / total) * 100).toFixed(0)
}

// ───── TAB: Receita & Vencimentos ─────
function ReceitaTab({
  revenue,
  aVencer,
  churn,
}: {
  revenue: RevenueResp | null
  aVencer: AVencerResp | null
  churn: ChurnResp | null
}) {
  if (!revenue || !aVencer || !churn) return <Loading />

  return (
    <div className="space-y-8">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard
          icon={Wallet}
          accent="emerald"
          label="Faturamento (montante)"
          value={fmtBRLcompact(revenue.kpis.montante_total)}
          sub={
            revenue.kpis.delta_montante_pct !== null ? (
              <Delta pct={revenue.kpis.delta_montante_pct} />
            ) : (
              <span className="text-zinc-500">
                {revenue.breakdown_tipo.novos.qtd +
                  revenue.breakdown_tipo.renovacoes.qtd +
                  revenue.breakdown_tipo.ascensoes.qtd}{" "}
                vendas
              </span>
            )
          }
        />
        <KpiCard
          icon={Wallet}
          accent="cyan"
          label="Cash Collected"
          value={fmtBRLcompact(revenue.kpis.cash_total)}
          sub={
            revenue.kpis.delta_cash_pct !== null ? (
              <Delta pct={revenue.kpis.delta_cash_pct} />
            ) : (
              <span className="text-zinc-500">recebido no período</span>
            )
          }
        />
        <KpiCard
          icon={TrendingDown}
          accent="violet"
          label="MRR estimado"
          value={fmtBRLcompact(revenue.kpis.mrr_estimado)}
          sub={<span className="text-zinc-500">base ativa {revenue.kpis.base_ativa}</span>}
        />
        <KpiCard
          icon={CalendarClock}
          accent={aVencer.valor_30d > 1_000_000 ? "amber" : "blue"}
          label="Oportunidade 30d"
          value={fmtBRLcompact(aVencer.valor_30d)}
          sub={
            <span className="text-zinc-500">
              {aVencer.total_30d} trilhas · {fmtBRLcompact(aVencer.valor_60d)} em 60d
              {aVencer.total_vencidos > 0 && (
                <>
                  {" "}· <span className="text-rose-300">
                    {fmtBRLcompact(aVencer.valor_vencidos)} já vencido
                  </span>
                </>
              )}
            </span>
          }
        />
      </section>

      {revenue.daily.length >= 2 && (
        <section>
          <SectionTitle>Receita diária no período</SectionTitle>
          <ChatChart
            spec={{
              type: "bar",
              data: revenue.daily.map((d) => ({
                name: fmtDate(d.dia),
                value: d.montante,
              })),
              format: "currency",
              accent: "emerald",
            }}
          />
        </section>
      )}

      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <BreakdownCard
          title="Novos clientes"
          qtd={revenue.breakdown_tipo.novos.qtd}
          montante={revenue.breakdown_tipo.novos.montante}
          cash={revenue.breakdown_tipo.novos.cash}
          color="emerald"
        />
        <BreakdownCard
          title="Renovações"
          qtd={revenue.breakdown_tipo.renovacoes.qtd}
          montante={revenue.breakdown_tipo.renovacoes.montante}
          cash={revenue.breakdown_tipo.renovacoes.cash}
          color="cyan"
        />
        <BreakdownCard
          title="Ascensões"
          qtd={revenue.breakdown_tipo.ascensoes.qtd}
          montante={revenue.breakdown_tipo.ascensoes.montante}
          cash={revenue.breakdown_tipo.ascensoes.cash}
          color="violet"
        />
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>
            Churn no período · {churn.kpis.churn_no_periodo} (precoce {churn.kpis.precoces_no_periodo})
          </SectionTitle>
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
            <div className="grid grid-cols-2 gap-3 text-[12px]">
              <Stat label="Churn total acumulado" value={String(churn.kpis.churn_total)} />
              <Stat label="No período" value={String(churn.kpis.churn_no_periodo)} emphasis />
              <Stat
                label="Precoces"
                value={`${churn.kpis.precoces_total} (${churn.kpis.pct_precoce.toFixed(1)}%)`}
              />
              <Stat label="Não renovação" value={String(churn.kpis.nao_renovacao)} />
            </div>
            <div className="mt-4 border-t border-white/[0.04] pt-3 text-[11px] text-zinc-500">
              Precoce = saída em ≤ {churn.precoce_dias} dias da compra. Critério a confirmar com Órbita.
            </div>
            {churn.breakdown_produto.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                  Churn por produto
                </div>
                <div className="space-y-1.5">
                  {churn.breakdown_produto.slice(0, 6).map((p) => (
                    <div
                      key={p.produto}
                      className="flex items-center justify-between text-[12px]"
                    >
                      <span className="text-zinc-400">{p.produto}</span>
                      <span className="tabular-nums text-zinc-200">{p.qtd}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div>
          <SectionTitle>Vencimentos · top 15 por valor (R$)</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Trilha</th>
                  <th className="px-3 py-2 text-left">Produto</th>
                  <th className="px-3 py-2 text-right">R$</th>
                  <th className="px-3 py-2 text-right">Vence</th>
                </tr>
              </thead>
              <tbody>
                {[...aVencer.buckets.vencidos, ...aVencer.buckets.ate_30d]
                  .sort((a, b) => b.valor_estimado - a.valor_estimado)
                  .slice(0, 15)
                  .map((m) => {
                    const vencido = m.dias_restantes < 0
                    return (
                      <tr
                        key={m.mentee_id}
                        className={
                          vencido
                            ? "border-b border-rose-500/10 bg-rose-500/[0.03] last:border-0"
                            : "border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]"
                        }
                      >
                        <td className="px-3 py-2 text-[12px] text-zinc-300">
                          {m.nome || "—"}
                          {m.guardia_nome && (
                            <span className="ml-1.5 text-[10px] text-zinc-600">
                              · {m.guardia_nome}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[12px] text-zinc-500">
                          {m.produto || "—"}
                        </td>
                        <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-emerald-300">
                          {fmtBRLcompact(m.valor_estimado)}
                          {m.valor_fonte === "estimativa" && (
                            <span className="ml-1 text-[9px] text-zinc-600">est</span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2 text-right text-[11px] tabular-nums ${
                            vencido ? "text-rose-300" : "text-zinc-400"
                          }`}
                        >
                          {vencido
                            ? `vencido ${Math.abs(m.dias_restantes)}d`
                            : m.dias_restantes === 0
                              ? "hoje"
                              : `em ${m.dias_restantes}d`}
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px] text-zinc-600">
            Ordenado por valor. <span className="text-zinc-500">est</span> = preço estimado pela
            mediana do produto (sem venda registrada). Restante vem da última venda da trilha.
          </p>
        </div>
      </section>

      {/* Pipeline R$ — buckets + por produto + por guardia */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <SectionTitle>Pipeline de renovação · R$ por bucket</SectionTitle>
          <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
            <PipelineBar
              label="Vencidos"
              qtd={aVencer.total_vencidos}
              valor={aVencer.valor_vencidos}
              max={Math.max(aVencer.valor_30d, aVencer.valor_60d - aVencer.valor_30d, aVencer.valor_90d - aVencer.valor_60d, aVencer.valor_vencidos)}
              color="rose"
            />
            <PipelineBar
              label="Até 30d"
              qtd={aVencer.total_30d}
              valor={aVencer.valor_30d}
              max={Math.max(aVencer.valor_30d, aVencer.valor_60d - aVencer.valor_30d, aVencer.valor_90d - aVencer.valor_60d, aVencer.valor_vencidos)}
              color="amber"
            />
            <PipelineBar
              label="31-60d"
              qtd={aVencer.total_60d - aVencer.total_30d}
              valor={aVencer.valor_60d - aVencer.valor_30d}
              max={Math.max(aVencer.valor_30d, aVencer.valor_60d - aVencer.valor_30d, aVencer.valor_90d - aVencer.valor_60d, aVencer.valor_vencidos)}
              color="cyan"
            />
            <PipelineBar
              label="61-90d"
              qtd={aVencer.total_90d - aVencer.total_60d}
              valor={aVencer.valor_90d - aVencer.valor_60d}
              max={Math.max(aVencer.valor_30d, aVencer.valor_60d - aVencer.valor_30d, aVencer.valor_90d - aVencer.valor_60d, aVencer.valor_vencidos)}
              color="emerald"
            />
            <div className="mt-3 border-t border-white/[0.04] pt-3 text-[11px]">
              <div className="flex items-baseline justify-between">
                <span className="text-zinc-500">Total exposição 90d + vencidos</span>
                <span className="text-[14px] font-bold tabular-nums text-zinc-100">
                  {fmtBRLcompact(aVencer.valor_90d + aVencer.valor_vencidos)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-1">
          <SectionTitle>Oportunidade por produto</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Produto</th>
                  <th className="px-3 py-2 text-right">Qtd</th>
                  <th className="px-3 py-2 text-right">R$ total</th>
                </tr>
              </thead>
              <tbody>
                {aVencer.por_produto.slice(0, 8).map((p) => (
                  <tr key={p.produto} className="border-b border-white/[0.04] last:border-0">
                    <td className="px-3 py-2 text-[12px] text-zinc-300">{p.produto}</td>
                    <td className="px-3 py-2 text-right text-[12px] tabular-nums text-zinc-500">
                      {p.qtd}
                    </td>
                    <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-emerald-300">
                      {fmtBRLcompact(p.valor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-1">
          <SectionTitle>Carteira em risco por guardiã</SectionTitle>
          <div className="overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full">
              <thead className="border-b border-white/[0.06] bg-white/[0.02]">
                <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-2 text-left">Guardiã</th>
                  <th className="px-3 py-2 text-right">Qtd</th>
                  <th className="px-3 py-2 text-right">R$</th>
                </tr>
              </thead>
              <tbody>
                {aVencer.por_guardia.slice(0, 10).map((g) => (
                  <tr key={g.cs_id} className="border-b border-white/[0.04] last:border-0">
                    <td className="px-3 py-2 text-[12px] text-zinc-300">
                      {g.nome || (
                        <span className="font-mono text-[10px] text-zinc-600">
                          {g.cs_id.slice(0, 8)}…
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-[12px] tabular-nums text-zinc-500">
                      {g.qtd}
                    </td>
                    <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums text-emerald-300">
                      {fmtBRLcompact(g.valor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  )
}

function TierRow({
  label,
  qtd,
  total,
  color,
}: {
  label: string
  qtd: number
  total: number
  color: "emerald" | "cyan" | "zinc"
}) {
  const pct = total > 0 ? (qtd / total) * 100 : 0
  const bg = {
    emerald: "bg-emerald-400/60",
    cyan: "bg-cyan-400/60",
    zinc: "bg-zinc-500/40",
  }[color]
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-zinc-300">{label}</span>
        <span className="tabular-nums text-zinc-500">
          <span className="font-semibold text-zinc-200">{qtd}</span> · {pct.toFixed(1)}%
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.04]">
        <div className={`h-full ${bg}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

function PipelineBar({
  label,
  qtd,
  valor,
  max,
  color,
}: {
  label: string
  qtd: number
  valor: number
  max: number
  color: "rose" | "amber" | "cyan" | "emerald"
}) {
  const pct = max > 0 ? (valor / max) * 100 : 0
  const bg = {
    rose: "bg-rose-400/60",
    amber: "bg-amber-400/60",
    cyan: "bg-cyan-400/60",
    emerald: "bg-emerald-400/60",
  }[color]
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-zinc-300">{label}</span>
        <span className="tabular-nums text-zinc-500">
          {qtd} · <span className="font-semibold text-zinc-200">{fmtBRLcompact(valor)}</span>
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.04]">
        <div className={`h-full ${bg}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

// ───── UI primitives ─────
function Loading() {
  return (
    <div className="space-y-3 text-[12px] text-zinc-500">
      <div className="h-24 animate-pulse rounded-xl bg-white/[0.02]" />
      <div className="h-48 animate-pulse rounded-xl bg-white/[0.02]" />
      <div className="h-24 animate-pulse rounded-xl bg-white/[0.02]" />
    </div>
  )
}
function SectionTitle({ children, trailing }: { children: React.ReactNode; trailing?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
        {children}
      </h2>
      {trailing}
    </div>
  )
}
function KpiCard({
  icon: Icon,
  accent,
  label,
  value,
  sub,
}: {
  icon: React.ElementType
  accent: "violet" | "cyan" | "blue" | "emerald" | "amber" | "rose"
  label: string
  value: string
  sub?: React.ReactNode
}) {
  const rgb = {
    violet: "168, 85, 247",
    cyan: "34, 211, 238",
    blue: "59, 130, 246",
    emerald: "16, 185, 129",
    amber: "245, 158, 11",
    rose: "244, 63, 94",
  }[accent]
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
        <Icon className="h-3 w-3" style={{ color: `rgb(${rgb})` }} />
        {label}
      </div>
      <div className="mt-2 text-[22px] font-bold tabular-nums text-zinc-100">{value}</div>
      {sub && <div className="text-[11px]">{sub}</div>}
    </div>
  )
}
function Delta({ pct }: { pct: number }) {
  const up = pct > 0.01
  const color =
    Math.abs(pct) < 0.01 ? "text-zinc-500" : up ? "text-emerald-300" : "text-rose-300"
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] tabular-nums ${color}`}>
      {pct > 0 ? "+" : ""}
      {(pct * 100).toFixed(1)}% vs anterior
    </span>
  )
}
function Stat({
  label,
  value,
  emphasis,
}: {
  label: string
  value: string | number
  emphasis?: boolean
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div
        className={`mt-0.5 tabular-nums ${
          emphasis ? "text-[14px] font-bold text-zinc-100" : "text-[12.5px] text-zinc-200"
        }`}
      >
        {value}
      </div>
    </div>
  )
}
function NpsBar({
  label,
  value,
  count,
  color,
}: {
  label: string
  value: number
  count: number
  color: "emerald" | "amber" | "rose"
}) {
  const bg = {
    emerald: "bg-emerald-400/60",
    amber: "bg-amber-400/60",
    rose: "bg-rose-400/60",
  }[color]
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-zinc-300">{label}</span>
        <span className="tabular-nums text-zinc-500">
          {count} · {value.toFixed(1)}%
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.04]">
        <div className={`h-full ${bg}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}
function FunnelRow({
  label,
  value,
  max,
  color,
}: {
  label: string
  value: number
  max: number
  color: "cyan" | "blue" | "violet" | "emerald"
}) {
  const pct = max > 0 ? (value / max) * 100 : 0
  const bg = {
    cyan: "bg-cyan-400/60",
    blue: "bg-blue-400/60",
    violet: "bg-violet-400/60",
    emerald: "bg-emerald-400/60",
  }[color]
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-zinc-300">{label}</span>
        <span className="tabular-nums text-zinc-500">
          {value.toLocaleString("pt-BR")} · {pct.toFixed(0)}%
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.04]">
        <div className={`h-full ${bg}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
function RiskCard({
  tier,
  tierColor,
  count,
  total,
  rangeLabel,
}: {
  tier: string
  tierColor: "rose" | "amber" | "blue" | "emerald"
  count: number
  total: number
  rangeLabel: string
}) {
  const pct = total > 0 ? (count / total) * 100 : 0
  const rgb = {
    rose: "244, 63, 94",
    amber: "245, 158, 11",
    blue: "59, 130, 246",
    emerald: "16, 185, 129",
  }[tierColor]
  return (
    <div
      className="rounded-xl border bg-white/[0.02] p-5"
      style={{ borderColor: `rgba(${rgb}, 0.2)` }}
    >
      <div
        className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em]"
        style={{ color: `rgb(${rgb})` }}
      >
        <AlertTriangle className="h-3 w-3" />
        {tier}
      </div>
      <div className="mt-2 text-[22px] font-bold tabular-nums text-zinc-100">{count}</div>
      <div className="text-[11px] text-zinc-500">
        {pct.toFixed(1)}% · faixa {rangeLabel}
      </div>
    </div>
  )
}
function BreakdownCard({
  title,
  qtd,
  montante,
  cash,
  color,
}: {
  title: string
  qtd: number
  montante: number
  cash: number
  color: "emerald" | "cyan" | "violet"
}) {
  const rgb = {
    emerald: "16, 185, 129",
    cyan: "34, 211, 238",
    violet: "168, 85, 247",
  }[color]
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
      <div
        className="text-[10px] font-semibold uppercase tracking-[0.18em]"
        style={{ color: `rgb(${rgb})` }}
      >
        {title}
      </div>
      <div className="mt-2 text-[22px] font-bold tabular-nums text-zinc-100">
        {qtd.toLocaleString("pt-BR")}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/[0.04] pt-3 text-[11px]">
        <div>
          <div className="text-zinc-500">Faturamento</div>
          <div className="text-zinc-200 tabular-nums">{fmtBRLcompact(montante)}</div>
        </div>
        <div>
          <div className="text-zinc-500">Cash</div>
          <div className="text-zinc-400 tabular-nums">{fmtBRLcompact(cash)}</div>
        </div>
      </div>
    </div>
  )
}
