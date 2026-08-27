// Payloads dos endpoints menores: séries diárias, reuniões, visão individual,
// chamadas por SDR e forecast. Todos derivam do mesmo dataset sintético, então
// os números batem entre as telas.

import { METAS_SDR, METAS_CLOSER } from "@/lib/config"
import type { Period } from "./aggregate"
import { slice, sum, groupBy, daysOf, businessDays, round } from "./aggregate"
import { rng, seedFrom } from "./rng"
import { CLOSERS, SDRS, PRODUTOS, SCORES } from "./dataset"

const r1 = (n: number) => Number(n.toFixed(1))
const r2 = (n: number) => Number(n.toFixed(2))
const pctOf = (p: number, t: number) => (t > 0 ? r1((p / t) * 100) : 0)

// ── Série diária comercial ─────────────────────────────────────────
export function buildComercialDaily(period: Period) {
  const cur = slice(period)
  const dias = daysOf(period)
  const vPorDia = groupBy(cur.vendas, (v) => v.data)
  const aPorDia = groupBy(cur.agendamentos, (a) => a.data)

  const daily = dias.map((dia) => {
    const vs = vPorDia.get(dia) ?? []
    return {
      dia,
      vendas: vs.length,
      receita: sum(vs.map((v) => v.cash)),
      faturamento: sum(vs.map((v) => v.receita)),
      agendamentos: (aPorDia.get(dia) ?? []).length,
    }
  })

  return {
    period,
    totais: {
      vendas: cur.vendas.length,
      cash_collected: sum(cur.vendas.map((v) => v.cash)),
      faturamento: sum(cur.vendas.map((v) => v.receita)),
      agendamentos: cur.agendamentos.length,
    },
    daily,
  }
}

// ── Reuniões ───────────────────────────────────────────────────────
export function buildReunioes(period: Period) {
  const cur = slice(period)
  const porCloser = groupBy(cur.agendamentos, (a) => a.closer)

  const by_closer = CLOSERS.map((name) => {
    const rows = porCloser.get(name) ?? []
    const realizados = rows.filter((a) => a.compareceu).length
    const no_show = rows.length - realizados
    return {
      name,
      agendados: rows.length,
      realizados,
      no_show,
      pendentes: 0,
      taxa_show: realizados + no_show > 0 ? r1((realizados / (realizados + no_show)) * 100) : 0,
      leads: rows.length,
    }
  })
    .filter((c) => c.agendados > 0)
    .sort((a, b) => b.agendados - a.agendados)

  const totBookings = cur.agendamentos.length
  const totRealizados = sum(by_closer.map((c) => c.realizados))
  const totNoShow = sum(by_closer.map((c) => c.no_show))

  return {
    available: true,
    cal_available: false,
    period,
    source: "Dataset sintético (demo)",
    totals: {
      bookings: totBookings,
      realizados: totRealizados,
      no_show: totNoShow,
      cancelados: 0,
      pendentes: totBookings - totRealizados - totNoShow,
      taxa_show:
        totRealizados + totNoShow > 0 ? r1((totRealizados / (totRealizados + totNoShow)) * 100) : 0,
    },
    by_closer,
    sheets: { total: totBookings, by_closer },
    cross: null,
    comparecimento_preenchido: 100,
    last_updated: new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  }
}

// ── Visão individual (SDR ou closer) ───────────────────────────────
function weeklyAgg(daily: { date: string; value: number }[]) {
  const weeks: { week: string; value: number }[] = []
  for (let i = 0; i < daily.length; i += 7) {
    const chunk = daily.slice(i, i + 7)
    weeks.push({ week: chunk[0]?.date ?? "", value: sum(chunk.map((d) => d.value)) })
  }
  return weeks
}

export function buildIndividual(period: Period, name: string, role: string) {
  const cur = slice(period)
  const isCloser = role === "closer"

  const leadsRows = cur.leads.filter((l) => l.sdr === name)
  const agendRows = cur.agendamentos.filter((a) => (isCloser ? a.closer : a.sdr) === name)
  const vendasRows = cur.vendas.filter((v) => (isCloser ? v.closer : v.sdr) === name)

  const leads = leadsRows.length
  const mql = leadsRows.filter((l) => l.virou_mql).length
  const agend = agendRows.length
  const vendas = vendasRows.length
  const fat = sum(vendasRows.map((v) => v.receita))
  const cash = sum(vendasRows.map((v) => v.cash))

  const totalBdays = businessDays(period)
  const elapsedBdays = Math.max(totalBdays, 1)

  const dias = daysOf(period)
  const lPorDia = groupBy(leadsRows, (l) => l.data)
  const aPorDia = groupBy(agendRows, (a) => a.data)
  const daily_leads = dias.map((date) => ({ date, value: (lPorDia.get(date) ?? []).length }))
  const daily_appts = dias.map((date) => ({ date, value: (aPorDia.get(date) ?? []).length }))

  const meta = isCloser
    ? { agendamentos: 0, faturamento: METAS_CLOSER[name]?.faturamento ?? 0 }
    : { agendamentos: METAS_SDR[name]?.agendamentos ?? 0, faturamento: METAS_SDR[name]?.faturamento ?? 0 }
  const metaFech = isCloser ? (METAS_CLOSER[name]?.fechamentos ?? 0) : 0

  const porProduto = groupBy(vendasRows, (v) => v.produto)

  return {
    role: isCloser ? "closer" : "sdr",
    name,
    kpis: {
      leads,
      mql,
      mql_rate: pctOf(mql, leads),
      agendamentos: agend,
      taxa_conversao: pctOf(agend, leads),
      vendas,
      faturamento: r2(fat),
      cash_collected: r2(cash),
      ticket_medio: vendas > 0 ? r2(fat / vendas) : 0,
      avg_leads_dia: r1(leads / elapsedBdays),
      avg_agend_dia: r1(agend / elapsedBdays),
    },
    metas: {
      agendamentos: meta.agendamentos,
      fechamentos: metaFech,
      faturamento: meta.faturamento,
      pct_agendamentos: pctOf(agend, meta.agendamentos),
      pct_fechamentos: pctOf(vendas, metaFech),
      pct_faturamento: pctOf(fat, meta.faturamento),
    },
    daily_leads,
    daily_appts,
    weekly_leads: weeklyAgg(daily_leads),
    weekly_appts: weeklyAgg(daily_appts),
    lead_scoring: SCORES.map((label) => ({
      label,
      value: leadsRows.filter((l) => l.score === label).length,
    })).filter((s) => s.value > 0),
    product_mix: PRODUTOS.map((produto) => ({
      produto,
      vendas: (porProduto.get(produto) ?? []).length,
    })).filter((p) => p.vendas > 0),
    dias_uteis: { total: totalBdays, elapsed: elapsedBdays, restantes: 0 },
    period_label: period.label,
  }
}

// ── Chamadas por SDR ───────────────────────────────────────────────
export function buildSdrChamadas(from: string, to: string) {
  const period = { start: from, end: to, label: "período" }
  const cur = slice(period)
  const next = rng(seedFrom("calls" + from + to))

  const sdrs = SDRS.map((sdr, i) => {
    const leads = cur.leads.filter((l) => l.sdr === sdr).length
    const agendamentos = cur.agendamentos.filter((a) => a.sdr === sdr).length
    const tentativas = round(leads * (2.1 + next() * 1.6))
    const atendidas = round(tentativas * (0.34 + next() * 0.2))
    return {
      sdr_id: `sdr-${i}`,
      sdr,
      tentativas,
      atendidas,
      leads_distintos: leads,
      numeros_distintos: round(leads * 0.94),
      duracao_total_seg: round(atendidas * (95 + next() * 130)),
      custo_total: r2(atendidas * (0.28 + next() * 0.2)),
      leads_recebidos: leads,
      agendamentos,
      taxa_atendimento: tentativas > 0 ? Math.round((atendidas / tentativas) * 100) : 0,
      ligacoes_por_lead: leads > 0 ? r2(tentativas / leads) : 0,
      agendamentos_por_atendida: atendidas > 0 ? Number((agendamentos / atendidas).toFixed(3)) : 0,
    }
  }).sort((a, b) => b.tentativas - a.tentativas)

  const qualificacao = Object.fromEntries(
    sdrs.map((s) => [
      s.sdr,
      SCORES.map((score) => {
        const leads = cur.leads.filter((l) => l.sdr === s.sdr && l.score === score).length
        return {
          score_lead: score,
          tentativas: round(leads * 2.4),
          atendidas: round(leads * 0.9),
          leads_distintos: leads,
        }
      }).filter((q) => q.leads_distintos > 0),
    ]),
  )

  return { period: { from, to }, sdrs, qualificacao }
}

// ── Forecast ───────────────────────────────────────────────────────
export function buildForecast(metric: string, horizon: number) {
  const hoje = new Date()
  const start = new Date(hoje)
  start.setDate(start.getDate() - 60)
  const f = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

  const hist = slice({ start: f(start), end: f(hoje), label: "60d" })
  const base =
    metric.includes("lead")
      ? hist.leads.length / 60
      : metric.includes("agend")
        ? hist.agendamentos.length / 60
        : sum(hist.vendas.map((v) => v.receita)) / 60

  const next = rng(seedFrom("fc" + metric + horizon))
  const points = Array.from({ length: horizon }, (_, i) => {
    const d = new Date(hoje)
    d.setDate(d.getDate() + i + 1)
    const drift = 1 + 0.0016 * i
    const point = base * drift * (0.9 + next() * 0.2)
    const spread = 0.16 + (i / horizon) * 0.18 // incerteza cresce com o horizonte
    return {
      forecast_for_date: f(d),
      point_estimate: round(point),
      lower_bound: round(point * (1 - spread)),
      upper_bound: round(point * (1 + spread)),
      model: "media_movel_demo",
    }
  })

  return {
    metric,
    horizon_days: horizon,
    model: "media_movel_demo",
    computed_at: new Date().toISOString(),
    points,
    total: {
      point_estimate: sum(points.map((p) => p.point_estimate)),
      lower_bound: sum(points.map((p) => p.lower_bound)),
      upper_bound: sum(points.map((p) => p.upper_bound)),
    },
  }
}
