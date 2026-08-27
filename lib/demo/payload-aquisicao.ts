// Payload de /api/aquisicao_global.
//
// Diferença de escopo em relação a /comercial: aqui entram TODOS os tipos de
// venda (Nova, Renovação, Ascensão) mais ingressos de evento. Em produção isso
// vinha da VIEW `hub`; aqui, do dataset sintético.

import { METAS_SQUAD } from "@/lib/config"
import type { Period } from "./aggregate"
import { slice, sum, groupBy, daysOf, previousPeriod, round } from "./aggregate"
import { rng, seedFrom } from "./rng"
import type { VendaRow } from "./dataset"

/** Investimento em mídia do dia — derivado dos leads, com CPL plausível. */
function spendDoDia(dia: string, leads: number): number {
  const next = rng(seedFrom("spend" + dia))
  const cpl = 82 + next() * 34 // R$ 82–116 por lead
  return round(leads * cpl)
}

const CAT_MAP: Record<string, string> = {
  Nova: "vendas_novas",
  "Renovação": "renovacoes",
  "Ascensão": "ascensoes",
}

const TIPO_LABEL: Record<string, string> = {
  Nova: "Nova",
  "Renovação": "Renovacao",
  "Ascensão": "Ascensao",
}

export function buildAquisicaoGlobal(period: Period, periodo: string) {
  const cur = slice(period)
  const prev = slice(previousPeriod(period))
  const prevP = previousPeriod(period)

  const agg = (rows: VendaRow[]) => ({
    qtd: rows.length,
    montante: sum(rows.map((v) => v.receita)),
    receita: sum(rows.map((v) => v.cash)),
  })

  const buildProd = (cat: string) => {
    const rows = cur.vendas.filter((v) => CAT_MAP[v.categoria] === cat)
    const a = agg(rows)
    return { ...a, ticket_medio: a.qtd > 0 ? a.montante / a.qtd : 0 }
  }

  // Ingressos de evento — volume menor, pagamento à vista.
  const nextIng = rng(seedFrom("ing" + period.start + period.end))
  const ingQtd = Math.round(38 + nextIng() * 46)
  const ingMontante = round(ingQtd * (1150 + nextIng() * 700))
  const ingressos = {
    qtd: ingQtd,
    montante: ingMontante,
    receita: ingMontante,
    ticket_medio: ingQtd > 0 ? ingMontante / ingQtd : 0,
  }

  // ── Investimento em mídia ──
  const dias = daysOf(period)
  const leadsPorDia = groupBy(cur.leads, (l) => l.data)
  const spendDaily = dias.map((d) => ({ dia: d, spend: spendDoDia(d, (leadsPorDia.get(d) ?? []).length) }))
  const spendTotal = sum(spendDaily.map((s) => s.spend))
  const prevSpend = sum(
    daysOf(prevP).map((d) => spendDoDia(d, prev.leads.filter((l) => l.data === d).length)),
  )

  const renovacoes = buildProd("renovacoes")
  const vendasNovas = buildProd("vendas_novas")
  const ascensoes = buildProd("ascensoes")
  const totalClientes = renovacoes.qtd + vendasNovas.qtd + ascensoes.qtd + ingressos.qtd

  const metricas_fundamentais = {
    renovacoes,
    vendas_novas: vendasNovas,
    ascensoes,
    ingressos,
    cac: {
      global: {
        valor: totalClientes > 0 ? spendTotal / totalClientes : null,
        total_clientes: totalClientes,
        spend: spendTotal,
      },
      vendas_novas: {
        valor: vendasNovas.qtd > 0 ? spendTotal / vendasNovas.qtd : null,
        qtd: vendasNovas.qtd,
        spend: spendTotal,
      },
      renovacoes: {
        valor: renovacoes.qtd > 0 ? spendTotal / renovacoes.qtd : null,
        qtd: renovacoes.qtd,
        spend: spendTotal,
      },
    },
  }

  // ── Quebras ──
  const porTipo = groupBy(cur.vendas, (v) => TIPO_LABEL[v.categoria] ?? v.categoria)
  const by_type = [...porTipo.entries()]
    .map(([tipo_venda, rows]) => ({
      tipo_venda,
      qtd: rows.length,
      valor: sum(rows.map((v) => v.receita)),
      cash: sum(rows.map((v) => v.cash)),
    }))
    .sort((a, b) => b.valor - a.valor)

  const porProduto = groupBy(cur.vendas, (v) => v.produto)
  const by_produto = [...porProduto.entries()]
    .map(([produto, rows]) => ({
      produto,
      qtd: rows.length,
      valor: sum(rows.map((v) => v.receita)),
      cash: sum(rows.map((v) => v.cash)),
    }))
    .sort((a, b) => b.valor - a.valor)

  const closerRows = (rows: VendaRow[]) =>
    [...groupBy(rows, (v) => v.closer).entries()]
      .map(([closer, rs]) => ({ closer, qtd: rs.length, valor: sum(rs.map((v) => v.receita)) }))
      .sort((a, b) => b.valor - a.valor)

  const by_closer = closerRows(cur.vendas).slice(0, 10)
  const by_closer_nova = closerRows(cur.vendas.filter((v) => v.categoria === "Nova")).slice(0, 12)

  const by_source = [...groupBy(cur.vendas, (v) => v.canal).entries()]
    .map(([source_table, rows]) => ({
      source_table,
      qtd: rows.length,
      valor: sum(rows.map((v) => v.receita)),
    }))
    .sort((a, b) => b.valor - a.valor)

  // ── Série diária ──
  const vendasPorDia = groupBy(cur.vendas, (v) => v.data)
  const spendMap = new Map(spendDaily.map((s) => [s.dia, s.spend]))
  const daily_trend = dias.map((dia) => {
    const rows = vendasPorDia.get(dia) ?? []
    return {
      dia,
      montante: sum(rows.map((v) => v.receita)),
      qtd: rows.length,
      recorrente: sum(rows.filter((v) => v.categoria !== "Nova").map((v) => v.receita)),
      spend: spendMap.get(dia) ?? 0,
    }
  })

  // ── Novo × Recorrente ──
  const novos = cur.vendas.filter((v) => v.categoria === "Nova")
  const recorrentes = cur.vendas.filter((v) => v.categoria !== "Nova")
  const natureza = {
    Novo: agg(novos),
    Recorrente: agg(recorrentes),
  }

  const total = sum(by_type.map((t) => t.valor)) + ingressos.montante
  const totalAnterior = sum(prev.vendas.map((v) => v.receita))

  // ── Meta e ritmo ──
  const meta = METAS_SQUAD.faturamento * 1.55 // aquisição global > só vendas novas
  let dias_restantes: number | null = null
  if (periodo === "mtd" || periodo === "this_month" || periodo === "month") {
    const hoje = new Date()
    const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0)
    let count = 0
    const cursor = new Date(hoje)
    cursor.setDate(cursor.getDate() + 1)
    while (cursor <= fimMes) {
      const dow = cursor.getDay()
      if (dow !== 0 && dow !== 6) count++
      cursor.setDate(cursor.getDate() + 1)
    }
    dias_restantes = count
  }

  const novasRows = cur.vendas.filter((v) => v.categoria === "Nova")
  const prevNovas = prev.vendas.filter((v) => v.categoria === "Nova")

  // Projeção 30d simples a partir do ritmo diário do período.
  const mediaDiaria = dias.length > 0 ? total / dias.length : 0
  const forecast_30d = {
    point: round(mediaDiaria * 30),
    lower: round(mediaDiaria * 30 * 0.82),
    upper: round(mediaDiaria * 30 * 1.21),
    model: "media_movel_demo",
    days: 30,
  }

  return {
    period,
    previous_period: prevP,
    total,
    total_anterior: totalAnterior,
    delta_pct: totalAnterior > 0 ? (total - totalAnterior) / totalAnterior : null,
    meta,
    meta_pct: meta > 0 ? total / meta : null,
    dias_restantes,
    run_rate: dias_restantes && dias_restantes > 0 ? (meta - total) / dias_restantes : null,
    cash_collected: sum(cur.vendas.map((v) => v.cash)),
    ticket_medio_nova: novasRows.length > 0 ? sum(novasRows.map((v) => v.receita)) / novasRows.length : 0,
    forecast_30d,
    by_type,
    by_produto,
    by_closer,
    by_closer_nova,
    by_source,
    metricas_fundamentais,
    categorias: {
      Aquisicao: vendasNovas,
      Ascensao: ascensoes,
      Renovacao: renovacoes,
    },
    daily_trend,
    natureza,
    prev_kpis: {
      total: totalAnterior,
      novos: prevNovas.length,
      ticket: prevNovas.length > 0 ? sum(prevNovas.map((v) => v.receita)) / prevNovas.length : 0,
      recorrente: sum(prev.vendas.filter((v) => v.categoria !== "Nova").map((v) => v.receita)),
      spend: prevSpend,
    },
  }
}
