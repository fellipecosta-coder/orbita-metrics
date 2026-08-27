// Payload de /api/marketing — as 4 abas do dashboard de marketing
// (Performance · Campanhas · Inteligência · Segmentos).
//
// Fork de portfólio: em produção a base era a tabela `trafego` (export diário
// do gerenciador de anúncios). Aqui as campanhas são sintéticas, derivadas dos
// leads do dataset — o mix de canal e o CPL saem coerentes com o volume.
//
// Atenção ao contrato: as taxas deste endpoint são FRAÇÕES (0–1), não %.

import type { Period } from "./aggregate"
import { slice, sum, groupBy, daysOf, previousPeriod, round } from "./aggregate"
import { rng, seedFrom } from "./rng"
import { PRODUTOS } from "./dataset"

const CAMPANHAS = [
  { nome: "IG_Reels_PDA_Pro_Conversao", canal: "Instagram", peso: 22 },
  { nome: "Meta_Retarget_Visitantes_30d", canal: "Meta", peso: 17 },
  { nome: "Google_Search_Marca", canal: "Google", peso: 14 },
  { nome: "Google_PMax_Aquisicao", canal: "Google PMax", peso: 12 },
  { nome: "IG_Stories_Starter_Leads", canal: "Instagram", peso: 11 },
  { nome: "YouTube_Depoimentos_Topo", canal: "YouTube", peso: 8 },
  { nome: "Meta_Lookalike_Compradores", canal: "Meta", peso: 7 },
  { nome: "TikTok_Conteudo_Aquisicao", canal: "TikTok", peso: 5 },
  { nome: "Parcerias_Indicacao_Afiliados", canal: "Parcerias", peso: 4 },
]

const CANAIS_PAGOS = ["Meta Ads", "Google Ads"]

function qualityBand(rate: number | null): string {
  if (rate === null) return "indef"
  if (rate >= 0.5) return "alto"
  if (rate >= 0.38) return "medio"
  return "baixo"
}

function monthsBackList(end: string, n: number): string[] {
  const out: string[] = []
  const d = new Date(end + "T00:00:00")
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`)
  }
  return out
}

export function buildMarketing(period: Period) {
  const cur = slice(period)
  const prevP = previousPeriod(period)
  const prev = slice(prevP)

  const leadsPagos = cur.leads.filter((l) => CANAIS_PAGOS.includes(l.canal)).length
  const prevPagos = prev.leads.filter((l) => CANAIS_PAGOS.includes(l.canal)).length
  const next = rng(seedFrom("mkt" + period.start))

  const cplBase = 88 + next() * 26
  const spend = round(leadsPagos * cplBase)
  const prevSpend = round(prevPagos * cplBase * 0.97)

  const totalLeads = cur.leads.length
  const mqls = cur.leads.filter((l) => l.virou_mql).length
  const vendasQtd = cur.vendas.length
  const montante = sum(cur.vendas.map((v) => v.receita))
  const receita = sum(cur.vendas.map((v) => v.cash))

  const impressoes = round(leadsPagos * (210 + next() * 90))
  const cliques = round(impressoes * (0.016 + next() * 0.012))

  // ── Série diária ──
  const dias = daysOf(period)
  const leadsPorDia = groupBy(cur.leads, (l) => l.data)
  const daily = dias.map((dia) => {
    const doDia = leadsPorDia.get(dia) ?? []
    const pagos = doDia.filter((l) => CANAIS_PAGOS.includes(l.canal)).length
    return { dia, spend: round(pagos * cplBase), leads: pagos }
  })

  // ── Campanhas ──
  const pesoTotal = sum(CAMPANHAS.map((c) => c.peso))
  const top_campaigns = CAMPANHAS.map((c) => {
    const share = c.peso / pesoTotal
    const cLeads = round(leadsPagos * share)
    const cSpend = round(spend * share * (0.86 + next() * 0.3))
    return {
      nome: c.nome,
      canal: c.canal,
      spend: cSpend,
      leads: cLeads,
      cpl: cLeads > 0 ? cSpend / cLeads : null,
    }
  }).sort((a, b) => b.spend - a.spend)

  // ── Canais ──
  const porCanal = groupBy(top_campaigns, (c) => c.canal)
  const channels = [...porCanal.entries()]
    .map(([canal, rows]) => {
      const s = sum(rows.map((r) => r.spend))
      const l = sum(rows.map((r) => r.leads))
      const imp = round(impressoes * (s / Math.max(spend, 1)))
      const clk = round(cliques * (s / Math.max(spend, 1)))
      return {
        canal,
        spend: s,
        leads: l,
        cpl: l > 0 ? s / l : null,
        ctr: imp > 0 ? clk / imp : null,
        impressoes: imp,
        cliques: clk,
        roas: s > 0 ? montante / s : null,
      }
    })
    .sort((a, b) => b.spend - a.spend)

  // ── Origem dos leads ──
  const porOrigem = groupBy(cur.leads, (l) => l.canal)
  const sources = [...porOrigem.entries()]
    .map(([source, rows]) => ({ source, qtd: rows.length }))
    .sort((a, b) => b.qtd - a.qtd)

  const lqTotal = totalLeads || 1
  const lead_quality = [...porOrigem.entries()]
    .map(([source, rows]) => {
      const mq = rows.filter((l) => l.virou_mql).length
      const rate = rows.length > 0 ? mq / rows.length : null
      return {
        source,
        vol: rows.length,
        mqls: mq,
        mql_rate: rate,
        share: rows.length / lqTotal,
        quality: qualityBand(rate),
      }
    })
    .sort((a, b) => b.vol - a.vol)

  // ── Série mensal (12 meses) ──
  const ds = slice({ start: "2000-01-01", end: period.end, label: "all" })
  const porMes = groupBy(ds.leads, (l) => l.data.slice(0, 7))
  const monthly_leads = monthsBackList(period.end, 12).map((mes) => {
    const rows = porMes.get(mes) ?? []
    const pago = rows.filter((l) => CANAIS_PAGOS.includes(l.canal)).length
    return {
      mes,
      pago,
      organico: Math.max(rows.length - pago, 0),
      total: rows.length,
      spend: round(pago * cplBase),
    }
  })

  // ── Segmentos por produto ──
  const porProduto = groupBy(cur.vendas, (v) => v.produto)
  const segTotal = montante || 1
  const segments = PRODUTOS.map((produto) => {
    const rows = porProduto.get(produto) ?? []
    const m = sum(rows.map((v) => v.receita))
    return {
      produto,
      qtd: rows.length,
      montante: m,
      receita: sum(rows.map((v) => v.cash)),
      ticket: rows.length > 0 ? m / rows.length : null,
      share: m / segTotal,
    }
  })
    .filter((s) => s.qtd > 0)
    .sort((a, b) => b.montante - a.montante)

  // ── KPIs ──
  const cpl = leadsPagos > 0 ? spend / leadsPagos : null
  const txLeadsMql = totalLeads > 0 ? mqls / totalLeads : null
  const prevMqls = prev.leads.filter((l) => l.virou_mql).length
  const prevTx = prev.leads.length > 0 ? prevMqls / prev.leads.length : null
  const compareceram = cur.agendamentos.filter((a) => a.compareceu).length

  return {
    period,
    previous_period: prevP,
    kpis: {
      spend,
      spend_delta_pct: prevSpend > 0 ? (spend - prevSpend) / prevSpend : null,
      leads_pagos: leadsPagos,
      leads_total: totalLeads,
      leads_delta_pct: prevPagos > 0 ? (leadsPagos - prevPagos) / prevPagos : null,
      cpl,
      ctr: impressoes > 0 ? cliques / impressoes : null,
      cpa: vendasQtd > 0 ? spend / vendasQtd : null,
      cac: vendasQtd > 0 ? spend / vendasQtd : null,
      roas: spend > 0 ? montante / spend : null,
      ticket_medio: vendasQtd > 0 ? montante / vendasQtd : 0,
      tx_leads_mql: txLeadsMql,
      tx_venda_ag: compareceram > 0 ? vendasQtd / compareceram : null,
      vendas_atribuidas: vendasQtd,
      faturamento_periodo: montante,
      receita_periodo: receita,
    },
    daily,
    top_campaigns,
    sources,
    funil: {
      total_leads: totalLeads,
      mqls,
      agendamentos: cur.agendamentos.length,
      vendas: vendasQtd,
    },
    monthly_leads,
    channels,
    lead_quality,
    segments,
    deltas: {
      tx_leads_mql_pp: txLeadsMql !== null && prevTx !== null ? txLeadsMql - prevTx : null,
      vendas_pp: vendasQtd - prev.vendas.length,
    },
  }
}
