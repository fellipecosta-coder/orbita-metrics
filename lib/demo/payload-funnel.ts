// Payload de /api/funnel_analysis — análise do funil por score de lead (A/B/C/D).
//
// Fork de portfólio: agregações em memória sobre o dataset sintético. Em
// produção eram 7 queries com CTEs e FULL OUTER JOIN sobre leads/hub/perdidos.

import type { Period } from "./aggregate"
import { slice, sum, groupBy } from "./aggregate"
import { SCORES, PRODUTOS, SDRS } from "./dataset"

const pctOf = (part: number, total: number) => (total > 0 ? +((part / total) * 100).toFixed(1) : 0)

/** Distribuição de um estágio por score: { A: {count, pct}, ... } */
function stageDist(counts: Record<string, number>, total: number) {
  const out: Record<string, { count: number; pct: number }> = {}
  for (const s of SCORES) {
    const n = counts[s] ?? 0
    if (n > 0) out[s] = { count: n, pct: pctOf(n, total) }
  }
  return out
}

function countByScore<T extends { score: string }>(rows: T[]): Record<string, number> {
  const m: Record<string, number> = {}
  for (const r of rows) m[r.score] = (m[r.score] ?? 0) + 1
  return m
}

export function buildFunnelAnalysis(period: Period) {
  const cur = slice(period)

  const desqualificados = cur.leads.filter((l) => l.desqualificado)
  const leadsScore = countByScore(cur.leads)
  const agendScore = countByScore(cur.agendamentos)
  const vendasScore = countByScore(cur.vendas)
  const disqScore = countByScore(desqualificados)

  const totalLeads = cur.leads.length
  const totalSales = cur.vendas.length
  const totalDisq = desqualificados.length

  // ── Conversão por score ──
  const conversion_by_score = SCORES.filter((s) => (leadsScore[s] ?? 0) > 0).map((s) => {
    const nLeads = leadsScore[s] ?? 0
    return {
      score: s,
      leads: nLeads,
      agendamentos: agendScore[s] ?? 0,
      vendas: vendasScore[s] ?? 0,
      desqualificados: disqScore[s] ?? 0,
      taxa_agendamento: pctOf(agendScore[s] ?? 0, nLeads),
      taxa_venda: pctOf(vendasScore[s] ?? 0, nLeads),
      taxa_desqualificacao: pctOf(disqScore[s] ?? 0, nLeads),
    }
  })

  // ── Produto por SDR ──
  const sdrs = SDRS.map((sdr) => {
    const rows = cur.vendas.filter((v) => v.sdr === sdr)
    const total_faturamento = sum(rows.map((v) => v.receita))
    const porProduto = groupBy(rows, (v) => v.produto)
    return {
      sdr,
      total_vendas: rows.length,
      total_faturamento,
      products: [...porProduto.entries()]
        .map(([produto, rs]) => ({
          produto,
          vendas: rs.length,
          faturamento: sum(rs.map((v) => v.receita)),
          pct_vendas: pctOf(rs.length, rows.length),
        }))
        .sort((a, b) => b.faturamento - a.faturamento),
    }
  })
    .filter((s) => s.total_vendas > 0)
    .sort((a, b) => b.total_faturamento - a.total_faturamento)

  const porProdutoGlobal = groupBy(cur.vendas, (v) => v.produto)
  const global_mix = [...porProdutoGlobal.entries()]
    .map(([produto, rs]) => {
      const fat = sum(rs.map((v) => v.receita))
      return {
        produto,
        vendas: rs.length,
        faturamento: fat,
        pct: pctOf(rs.length, totalSales),
        ticket_medio: rs.length > 0 ? Math.round(fat / rs.length) : 0,
      }
    })
    .sort((a, b) => b.faturamento - a.faturamento)

  // ── Comparativo por SDR ──
  const sdr_comparison = SDRS.map((sdr) => {
    const ls = cur.leads.filter((l) => l.sdr === sdr)
    const vs = cur.vendas.filter((v) => v.sdr === sdr)
    const ds = desqualificados.filter((l) => l.sdr === sdr)
    return {
      sdr,
      leads: ls.length,
      vendas: vs.length,
      faturamento: sum(vs.map((v) => v.receita)),
      desqualificados: ds.length,
      taxa_conversao: pctOf(vs.length, ls.length),
      taxa_desqualificacao: pctOf(ds.length, ls.length),
    }
  }).sort((a, b) => b.faturamento - a.faturamento)

  // ── Motivos de desqualificação ──
  const porMotivo = groupBy(
    desqualificados.filter((l) => l.dq_reason),
    (l) => l.dq_reason as string,
  )
  const dq_reasons = [...porMotivo.entries()]
    .map(([reason, rs]) => ({ reason, count: rs.length, pct: pctOf(rs.length, totalDisq) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)

  // ── Ticket médio por score ──
  const ticket_by_score = SCORES.map((score) => {
    const rs = cur.vendas.filter((v) => v.score === score)
    const fat = sum(rs.map((v) => v.receita))
    return {
      score,
      ticket_medio: rs.length > 0 ? Math.round(fat / rs.length) : 0,
      total_faturamento: fat,
      vendas: rs.length,
    }
  }).filter((t) => t.vendas > 0)

  const score_comparison = SCORES.map((score) => ({
    score,
    vendas: vendasScore[score] ?? 0,
    desqualificados: disqScore[score] ?? 0,
    pct_vendas: pctOf(vendasScore[score] ?? 0, totalSales),
    pct_desqualificados: pctOf(disqScore[score] ?? 0, totalDisq),
  })).filter((s) => s.vendas > 0 || s.desqualificados > 0)

  return {
    available: true,
    period_label: period.label,
    last_updated: new Date().toISOString(),
    score_by_stage: {
      stages: {
        leads: stageDist(leadsScore, totalLeads),
        desqualificados: stageDist(disqScore, totalDisq),
        agendamentos: stageDist(agendScore, cur.agendamentos.length),
        vendas: stageDist(vendasScore, totalSales),
      },
      conversion_by_score,
    },
    product_by_sdr: {
      available: sdrs.length > 0,
      sdrs,
      products: [...PRODUTOS],
      global_mix,
    },
    profile_comparison: {
      total_leads: totalLeads,
      total_sales: totalSales,
      total_disqualified: totalDisq,
      taxa_conversao_global: pctOf(totalSales, totalLeads),
      taxa_desqualificacao_global: pctOf(totalDisq, totalLeads),
      score_comparison,
      sdr_comparison,
      dq_reasons,
      ticket_by_score,
    },
  }
}
