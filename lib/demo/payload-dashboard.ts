// Monta o payload de /api/dashboard_data a partir do dataset sintético.
// Mesma forma que a versão de produção devolvia — só a origem dos dados muda.

import { METAS_SQUAD, METAS_SDR } from "@/lib/config"
import type { Period } from "./aggregate"
import {
  slice, sum, pct, round, groupBy, daysOf, businessDays, previousPeriod, delta, sparkline,
} from "./aggregate"
import { CLOSERS, SDRS, PRODUTOS, PAGAMENTOS, SCORES } from "./dataset"

/** Fração do período já decorrida — base da projeção linear. */
function elapsedFraction(p: Period): { elapsed: number; total: number } {
  const total = businessDays(p)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const endIso = p.end
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  const cut = endIso < todayIso ? endIso : todayIso
  const elapsed = businessDays({ ...p, end: cut < p.start ? p.start : cut })
  return { elapsed: Math.max(elapsed, 1), total: Math.max(total, 1) }
}

export function buildDashboardData(period: Period) {
  const cur = slice(period)
  const prev = slice(previousPeriod(period))

  const faturamento = sum(cur.vendas.map((v) => v.receita))
  const cash = sum(cur.vendas.map((v) => v.cash))
  const vendas = cur.vendas.length
  const leads = cur.leads.length
  const mqls = cur.leads.filter((l) => l.virou_mql).length
  const agend = cur.agendamentos.length

  const fatPrev = sum(prev.vendas.map((v) => v.receita))
  const cashPrev = sum(prev.vendas.map((v) => v.cash))
  const mqlsPrev = prev.leads.filter((l) => l.virou_mql).length

  // ── Série diária ──
  const dias = daysOf(period)
  const leadsPorDia = groupBy(cur.leads, (l) => l.data)
  const agendPorDia = groupBy(cur.agendamentos, (a) => a.data)
  const vendasPorDia = groupBy(cur.vendas, (v) => v.data)

  const daily_trend = dias.map((d) => {
    const vs = vendasPorDia.get(d) ?? []
    return {
      date: d,
      leads: (leadsPorDia.get(d) ?? []).length,
      agendamentos: (agendPorDia.get(d) ?? []).length,
      vendas: vs.length,
      faturamento: sum(vs.map((v) => v.receita)),
      cash: sum(vs.map((v) => v.cash)),
    }
  })

  const sparklines = {
    faturamento: sparkline(daily_trend.map((d) => d.faturamento)),
    leads: sparkline(daily_trend.map((d) => d.leads)),
    agendamentos: sparkline(daily_trend.map((d) => d.agendamentos)),
    vendas: sparkline(daily_trend.map((d) => d.vendas)),
  }

  // ── Funil ──
  const compareceram = cur.agendamentos.filter((a) => a.compareceu).length
  const funnel = [
    { name: "Leads", value: leads },
    { name: "MQLs", value: mqls },
    { name: "Agendamentos", value: agend },
    { name: "Compareceram", value: compareceram },
    { name: "Vendas", value: vendas },
  ]
  const funnel_conversions = [
    { from: "Leads", to: "MQLs", rate: pct(mqls, leads) },
    { from: "MQLs", to: "Agendamentos", rate: pct(agend, mqls) },
    { from: "Agendamentos", to: "Compareceram", rate: pct(compareceram, agend) },
    { from: "Compareceram", to: "Vendas", rate: pct(vendas, compareceram) },
  ]

  // ── Projeção linear pelo ritmo de dias úteis ──
  const { elapsed, total } = elapsedFraction(period)
  const project = (n: number) => round((n / elapsed) * total)

  // ── Metas ──
  const metaFat = METAS_SQUAD.faturamento
  const metaLeads = METAS_SQUAD.leads
  const metaMqls = METAS_SQUAD.mqls
  const metaAg = METAS_SQUAD.agendamentos
  const metaFech = METAS_SQUAD.vendas
  const restantes = Math.max(total - elapsed, 0)
  const meta_diaria = {
    faturamento: restantes > 0 ? round(Math.max(metaFat - faturamento, 0) / restantes) : 0,
    leads: restantes > 0 ? round(Math.max(metaLeads - leads, 0) / restantes) : 0,
    mqls: restantes > 0 ? round(Math.max(metaMqls - mqls, 0) / restantes) : 0,
    agendamentos: restantes > 0 ? round(Math.max(metaAg - agend, 0) / restantes) : 0,
    fechamentos: restantes > 0 ? round(Math.max(metaFech - vendas, 0) / restantes) : 0,
    dias_restantes: restantes,
  }

  // ── Ranking de closers ──
  const porCloser = groupBy(cur.vendas, (v) => v.closer)
  const closers = CLOSERS.map((name) => {
    const rows = porCloser.get(name) ?? []
    const fat = sum(rows.map((v) => v.receita))
    const agendDoCloser = cur.agendamentos.filter((a) => a.closer === name && a.compareceu).length
    return {
      name,
      vendas: rows.length,
      pct_total: pct(rows.length, vendas),
      faturamento: fat,
      cash_collected: sum(rows.map((v) => v.cash)),
      conversao: pct(rows.length, agendDoCloser),
    }
  }).sort((a, b) => b.faturamento - a.faturamento)

  // ── Ranking de SDRs ──
  const sdrs = SDRS.map((name) => {
    const ls = cur.leads.filter((l) => l.sdr === name)
    const ag = cur.agendamentos.filter((a) => a.sdr === name)
    const vs = cur.vendas.filter((v) => v.sdr === name)
    const meta = METAS_SDR[name]?.agendamentos ?? 0
    return {
      name,
      leads: ls.length,
      agendamentos: ag.length,
      taxa_conversao: pct(vs.length, ag.length),
      faturamento_atribuido: sum(vs.map((v) => v.receita)),
      meta_agend: meta,
      pct_meta_agend: pct(ag.length, meta),
    }
  }).sort((a, b) => b.agendamentos - a.agendamentos)

  // ── Mix de produto ──
  const porProduto = groupBy(cur.vendas, (v) => v.produto)
  const product_mix = PRODUTOS.map((produto) => {
    const rows = porProduto.get(produto) ?? []
    const fat = sum(rows.map((v) => v.receita))
    return { produto, vendas: rows.length, faturamento: fat, pct_faturamento: pct(fat, faturamento) }
  })
    .filter((p) => p.vendas > 0)
    .sort((a, b) => b.faturamento - a.faturamento)

  // ── Formas de pagamento ──
  const porPagamento = groupBy(cur.vendas, (v) => v.forma_pagamento)
  const payment_methods = PAGAMENTOS.map((metodo) => {
    const rows = porPagamento.get(metodo) ?? []
    const fat = sum(rows.map((v) => v.receita))
    const c = sum(rows.map((v) => v.cash))
    return {
      metodo, vendas: rows.length, faturamento: fat,
      cash_collected: c, pct_recebido: pct(c, fat),
    }
  })
    .filter((p) => p.vendas > 0)
    .sort((a, b) => b.faturamento - a.faturamento)

  // ── Tempo de negociação ──
  const diasNeg = cur.vendas.map((v) => v.dias_negociacao).sort((a, b) => a - b)
  const bucket = (lo: number, hi: number) => diasNeg.filter((d) => d >= lo && d <= hi).length
  const negotiation_time = diasNeg.length
    ? {
        media_dias: +(sum(diasNeg) / diasNeg.length).toFixed(1),
        mediana_dias: diasNeg[Math.floor(diasNeg.length / 2)],
        buckets: [
          { range: "0-2d", count: bucket(0, 2), pct: pct(bucket(0, 2), diasNeg.length) },
          { range: "3-7d", count: bucket(3, 7), pct: pct(bucket(3, 7), diasNeg.length) },
          { range: "8-14d", count: bucket(8, 14), pct: pct(bucket(8, 14), diasNeg.length) },
          { range: "15-30d", count: bucket(15, 30), pct: pct(bucket(15, 30), diasNeg.length) },
          { range: "30+d", count: bucket(31, 9999), pct: pct(bucket(31, 9999), diasNeg.length) },
        ].filter((b) => b.count > 0),
      }
    : { media_dias: 0, mediana_dias: 0, buckets: [] }

  // ── Distribuição de score ──
  const lead_scoring = SCORES.map((label) => ({
    label,
    value: cur.leads.filter((l) => l.score === label).length,
  })).filter((s) => s.value > 0)

  // ── Ritmo vs meta ──
  const paceRatio = metaFat > 0 ? +((faturamento / metaFat) / (elapsed / total)).toFixed(2) : 0
  const paceStatus = paceRatio >= 1.05 ? "acima" : paceRatio >= 0.9 ? "no_ritmo" : "abaixo"

  return {
    kpis: {
      faturamento,
      cash_collected: cash,
      pct_recebido: pct(cash, faturamento),
      volume_vendas: vendas,
      ticket_medio: vendas > 0 ? round(faturamento / vendas) : 0,
      total_leads: leads,
      total_mql: mqls,
      total_agendamentos: agend,
      taxa_agendamento: pct(agend, mqls),
      taxa_conversao: pct(vendas, agend),
    },
    kpi_delta: {
      faturamento: delta(faturamento, fatPrev),
      cash_collected: delta(cash, cashPrev),
      volume_vendas: delta(vendas, prev.vendas.length),
      total_leads: delta(leads, prev.leads.length),
      total_mql: delta(mqls, mqlsPrev),
      total_agendamentos: delta(agend, prev.agendamentos.length),
    },
    sparklines,
    daily_trend,
    funnel,
    funnel_conversions,
    forecast: {
      faturamento: project(faturamento),
      cash_collected: project(cash),
      volume_vendas: project(vendas),
      total_leads: project(leads),
      total_mql: project(mqls),
      total_agendamentos: project(agend),
    },
    metas: {
      faturamento: metaFat,
      leads: metaLeads,
      mqls: metaMqls,
      agendamentos: metaAg,
      fechamentos: metaFech,
      pct_faturamento: pct(faturamento, metaFat),
      pct_leads: pct(leads, metaLeads),
      pct_mqls: pct(mqls, metaMqls),
      pct_agendamentos: pct(agend, metaAg),
      pct_fechamentos: pct(vendas, metaFech),
      ticket_medio_meta: METAS_SQUAD.ticket_medio,
    },
    meta_diaria,
    negotiation_time,
    lead_scoring,
    closers,
    sdrs,
    product_mix,
    payment_methods,
    last_updated: new Date().toISOString(),
    period_label: `${period.start.split("-").reverse().join("/")} — ${period.end.split("-").reverse().join("/")}`,
    filters: {
      sdrs: sdrs.map((s) => s.name).sort(),
      closers: closers.map((c) => c.name).sort(),
      products: product_mix.map((p) => p.produto).sort(),
    },
    pace_status: paceStatus,
    pace_ratio: paceRatio,
    elapsed_days: elapsed,
  }
}
