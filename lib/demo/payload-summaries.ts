// Payloads dos cards de resumo por setor (/hub) e do pipeline comercial.
// Shapes definidos em lib/types.ts — aqui preenchidos com o dataset sintético.

import type { Period } from "./aggregate"
import { slice, sum, groupBy, daysOf, previousPeriod, delta, sparkline, round } from "./aggregate"
import { rng, seedFrom, weighted } from "./rng"
import { CLOSERS, SDRS, PRODUTOS, SCORES } from "./dataset"

const pctOf = (p: number, t: number) => (t > 0 ? +((p / t) * 100).toFixed(1) : 0)

// ── Comercial ──────────────────────────────────────────────────────
export function buildComercialSummary(period: Period) {
  const cur = slice(period)
  const dias = daysOf(period)
  const vendasPorDia = groupBy(cur.vendas, (v) => v.data)
  const leadsPorDia = groupBy(cur.leads, (l) => l.data)

  const porCloser = groupBy(cur.vendas, (v) => v.closer)
  const topCloser = [...porCloser.entries()].sort(
    (a, b) => sum(b[1].map((v) => v.receita)) - sum(a[1].map((v) => v.receita)),
  )[0]
  const porSdr = groupBy(cur.agendamentos, (a) => a.sdr)
  const topSdr = [...porSdr.entries()].sort((a, b) => b[1].length - a[1].length)[0]

  return {
    faturamento: sum(cur.vendas.map((v) => v.receita)),
    cash_collected: sum(cur.vendas.map((v) => v.cash)),
    volume_vendas: cur.vendas.length,
    total_leads: cur.leads.length,
    total_mql: cur.leads.filter((l) => l.virou_mql).length,
    total_agendamentos: cur.agendamentos.length,
    conversion_rate: pctOf(cur.vendas.length, cur.agendamentos.length),
    top_closer: topCloser?.[0] ?? CLOSERS[0],
    top_sdr: topSdr?.[0] ?? SDRS[0],
    sparklines: {
      faturamento: sparkline(dias.map((d) => sum((vendasPorDia.get(d) ?? []).map((v) => v.receita)))),
      leads: sparkline(dias.map((d) => (leadsPorDia.get(d) ?? []).length)),
      vendas: sparkline(dias.map((d) => (vendasPorDia.get(d) ?? []).length)),
    },
  }
}

// ── Marketing ──────────────────────────────────────────────────────
const CANAIS_PAGOS = ["Meta Ads", "Google Ads"]

export function buildMarketingSummary(period: Period) {
  const cur = slice(period)
  const prev = slice(previousPeriod(period))
  const dias = daysOf(period)

  const calc = (s: ReturnType<typeof slice>) => {
    const pagos = s.leads.filter((l) => CANAIS_PAGOS.includes(l.canal))
    const organico = s.leads.length - pagos.length
    const next = rng(seedFrom("spend" + s.period.start))
    const investido = round(pagos.length * (82 + next() * 34))
    return {
      total_investido: investido,
      leads_ads: pagos.length,
      cpl_medio: pagos.length > 0 ? round(investido / pagos.length) : 0,
      leads_organico: organico,
      total_leads: s.leads.length,
      total_mql: s.leads.filter((l) => l.virou_mql).length,
      mql_rate: pctOf(s.leads.filter((l) => l.virou_mql).length, s.leads.length),
    }
  }

  const c = calc(cur)
  const p = calc(prev)
  const leadsPorDia = groupBy(cur.leads, (l) => l.data)

  return {
    ...c,
    sparklines: {
      investimento: sparkline(
        dias.map((d) => {
          const n = (leadsPorDia.get(d) ?? []).filter((l) => CANAIS_PAGOS.includes(l.canal)).length
          return round(n * 95)
        }),
      ),
      leads: sparkline(dias.map((d) => (leadsPorDia.get(d) ?? []).length)),
    },
    _delta: {
      total_investido: delta(c.total_investido, p.total_investido),
      leads_ads: delta(c.leads_ads, p.leads_ads),
      cpl_medio: delta(c.cpl_medio, p.cpl_medio),
      leads_organico: delta(c.leads_organico, p.leads_organico),
      total_leads: delta(c.total_leads, p.total_leads),
      total_mql: delta(c.total_mql, p.total_mql),
      mql_rate: delta(c.mql_rate, p.mql_rate),
    },
    _compare_label: "vs. período anterior",
  }
}

// ── Produto / CS ───────────────────────────────────────────────────
export function buildProdutoSummary(period: Period) {
  const cur = slice(period)
  const ds = slice({ start: "2000-01-01", end: period.end, label: "acumulado" })

  // Base ativa: acumulado de vendas novas menos um churn estimado.
  const novas = ds.vendas.filter((v) => v.categoria === "Nova").length
  const base_ativa = round(novas * 0.78)
  const porProduto = groupBy(ds.vendas, (v) => v.produto)
  const conta = (p: string) => round((porProduto.get(p)?.length ?? 0) * 0.78)

  const renovacoes = cur.vendas.filter((v) => v.categoria === "Renovação").length
  const ascensoes = cur.vendas.filter((v) => v.categoria === "Ascensão").length

  const dias = daysOf(period)
  const vendasPorDia = groupBy(cur.vendas, (v) => v.data)

  return {
    base_ativa,
    pda_pro: conta("PDA Pro"),
    pda_starter: conta("PDA Starter"),
    aurora: conta("Aurora"),
    renovacoes_mes: renovacoes,
    taxa_renovacao: null, // exige coorte — indisponível na demo, UI mostra "—"
    ascensoes_mes: ascensoes,
    churn_mes: null,
    churn_rate: null,
    retention_rate: null,
    ltv: null,
    trend: sparkline(dias.map((d) => (vendasPorDia.get(d) ?? []).length)),
    source: "Dataset sintético (demo)",
  }
}

// ── Eventos ────────────────────────────────────────────────────────
export function buildEventosSummary(period: Period) {
  const next = rng(seedFrom("eventos" + period.start))
  const capacidade = 420
  const ingressos_vendidos = Math.round(capacidade * (0.62 + next() * 0.3))
  const ticket_medio = round(1150 + next() * 700)
  const receita = ingressos_vendidos * ticket_medio
  const eventos_ytd = 3 + Math.floor(next() * 3)

  return {
    proximo_evento: "Encontro Órbita · Edição 10",
    ingressos_vendidos,
    capacidade,
    ocupacao: pctOf(ingressos_vendidos, capacidade),
    receita,
    ticket_medio,
    eventos_realizados_ytd: eventos_ytd,
    receita_ytd: receita * eventos_ytd,
    trend: Array.from({ length: 12 }, (_, i) => round(180 + next() * 240 + i * 8)),
    source: "Dataset sintético (demo)",
  }
}

// ── RH ─────────────────────────────────────────────────────────────
export function buildRHSummary() {
  const next = rng(seedFrom("rh-demo"))
  const ativos = CLOSERS.length + SDRS.length + 24
  return {
    ativos,
    admissoes: 2 + Math.floor(next() * 3),
    demissoes: 1 + Math.floor(next() * 2),
    turnover_rate: +(2.4 + next() * 1.6).toFixed(1),
    enps: 62 + Math.floor(next() * 18),
    meta_enps: 70,
    time_to_fill_no_prazo: 6 + Math.floor(next() * 4),
    time_to_fill_fora: 1 + Math.floor(next() * 3),
    trend: Array.from({ length: 12 }, (_, i) => ativos - 8 + i + Math.floor(next() * 3)),
  }
}

// ── Pipeline comercial ─────────────────────────────────────────────
const ESTAGIOS = [
  "Novo Deal", "Pré-Qualificação", "Abordagem", "Conexão",
  "Reunião Agendada", "Proposta Enviada", "Negociação",
] as const
const ESTAGIO_W = [26, 18, 16, 13, 12, 9, 6]

export function buildPipeline(period: Period) {
  const cur = slice(period)
  const next = rng(seedFrom("pipeline" + period.start))

  // Deals abertos: derivados dos agendamentos que ainda não viraram venda.
  const nDeals = Math.max(40, round(cur.agendamentos.length * 0.55))
  const deals = Array.from({ length: nDeals }, (_, i) => {
    const stage = weighted(next(), ESTAGIOS, ESTAGIO_W)
    const closer = CLOSERS[Math.floor(next() * CLOSERS.length)]
    const sdr = SDRS[Math.floor(next() * SDRS.length)]
    const produto = PRODUTOS[Math.floor(next() * PRODUTOS.length)]
    const amount = round((14000 + next() * 62000) / 100) * 100
    const daysCreated = 1 + Math.floor(next() * 62)
    return {
      id: `D-${i}`,
      deal_name: `${produto} · Oportunidade ${String(i + 1).padStart(3, "0")}`,
      stage,
      created_time: new Date(Date.now() - daysCreated * 86400000).toISOString(),
      modified_time: new Date(Date.now() - Math.floor(next() * 6) * 86400000).toISOString(),
      amount,
      sdr,
      closer,
      owner: closer,
      score_lead_mkt: SCORES[Math.floor(next() * SCORES.length)],
      hora_reuniao: null,
      days_in_stage: 1 + Math.floor(next() * 21),
      days_since_created: daysCreated,
    }
  })

  const porEstagio = groupBy(deals, (d) => d.stage)
  const stages = ESTAGIOS.map((stage) => {
    const rows = porEstagio.get(stage) ?? []
    return { stage, count: rows.length, pct: pctOf(rows.length, deals.length) }
  })

  const byPessoa = (key: "sdr" | "closer") =>
    [...groupBy(deals, (d) => d[key]).entries()]
      .map(([name, rows]) => ({
        name,
        count: rows.length,
        stages: Object.fromEntries(
          ESTAGIOS.map((s) => [s, rows.filter((r) => r.stage === s).length]),
        ) as Record<string, number>,
      }))
      .sort((a, b) => b.count - a.count)

  const compareceu = cur.agendamentos.filter((a) => a.compareceu).length
  const score_distribution = SCORES.map((score) => {
    const n = deals.filter((d) => d.score_lead_mkt === score).length
    return { score, count: n, pct: pctOf(n, deals.length) }
  })

  const valor_total = sum(deals.map((d) => d.amount))
  const PESO: Record<string, number> = {
    "Novo Deal": 0.05, "Pré-Qualificação": 0.1, Abordagem: 0.18,
    "Conexão": 0.28, "Reunião Agendada": 0.42, "Proposta Enviada": 0.62, "Negociação": 0.78,
  }

  return {
    available: true,
    period: period.label,
    total_deals: deals.length,
    stages,
    by_sdr: byPessoa("sdr"),
    by_closer: byPessoa("closer"),
    sessions: {
      total: cur.agendamentos.length,
      compareceu,
      nao_compareceu: cur.agendamentos.length - compareceu,
      taxa_comparecimento: pctOf(compareceu, cur.agendamentos.length),
      upcoming: deals
        .filter((d) => d.stage === "Reunião Agendada")
        .slice(0, 6)
        .map((d) => ({
          deal_name: d.deal_name,
          hora_reuniao: `${9 + Math.floor(next() * 9)}:00`,
          closer: d.closer,
          sdr: d.sdr,
        })),
    },
    faturamento_ganho: sum(cur.vendas.map((v) => v.receita)),
    score_distribution,
    last_updated: new Date().toISOString(),
    // Campos consumidos diretamente pela view de pipeline
    deals_abertos: deals.length,
    valor_total,
    valor_ponderado: round(sum(deals.map((d) => d.amount * (PESO[d.stage] ?? 0.2)))),
    deals,
    by_closer_valor: [...groupBy(deals, (d) => d.closer).entries()]
      .map(([name, rows]) => ({
        name,
        count: rows.length,
        total_amount: sum(rows.map((r) => r.amount)),
      }))
      .sort((a, b) => b.total_amount - a.total_amount),
  }
}
