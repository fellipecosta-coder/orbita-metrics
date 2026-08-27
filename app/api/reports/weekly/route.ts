// GET /api/reports/weekly?week=this|last — relatório semanal executivo.
//
// Fork de portfólio: monta o relatório a partir do dataset sintético, mantendo
// a estrutura da versão de produção (KPIs, ranking de closers, CS, marketing,
// eventos e alertas derivados de sinal real, não hardcoded).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { METAS_CLOSER } from "@/lib/config"
import { slice, sum, groupBy, businessDays } from "@/lib/demo/aggregate"
import { buildDashboardData } from "@/lib/demo/payload-dashboard"
import { buildEventosSummary } from "@/lib/demo/payload-summaries"
import { buildMarketingSummary } from "@/lib/demo/payload-summaries"
import { GUARDIAS_CS } from "@/lib/demo/payload-produto"
import { rng, seedFrom } from "@/lib/demo/rng"

export const runtime = "nodejs"

const f = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** Janela da semana (segunda a domingo) atual ou anterior, + a semana antes dela. */
function weekWindows(which: "this" | "last") {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const dow = today.getDay() || 7
  const thisMon = new Date(today)
  thisMon.setDate(thisMon.getDate() - dow + 1)

  const start = new Date(thisMon)
  if (which === "last") start.setDate(start.getDate() - 7)
  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  const prevStart = new Date(start)
  prevStart.setDate(prevStart.getDate() - 7)
  const prevEnd = new Date(prevStart)
  prevEnd.setDate(prevEnd.getDate() + 6)

  return { start: f(start), end: f(end), prevStart: f(prevStart), prevEnd: f(prevEnd) }
}

const fmtMoney = (v: number) =>
  Math.abs(v) >= 1_000_000
    ? `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
    : Math.abs(v) >= 1_000
      ? `R$ ${(v / 1_000).toFixed(0)}k`
      : `R$ ${Math.round(v)}`

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const which = (url.searchParams.get("week") === "last" ? "last" : "this") as "this" | "last"
  const w = weekWindows(which)
  const label = which === "last" ? "Semana anterior" : "Semana atual"

  try {
    const period = { start: w.start, end: w.end, label }
    const prevPeriod = { start: w.prevStart, end: w.prevEnd, label: "Semana -1" }
    const cur = slice(period)
    const prev = slice(prevPeriod)
    const dash = buildDashboardData(period)
    const k = dash.kpis

    const diasUteis = Math.max(businessDays(period), 1)
    const fatorSemana = diasUteis / 22 // proração da meta mensal → semana

    // ── Faturamento por tipo ──
    const porTipo = (rows: typeof cur.vendas, cats: string[]) =>
      rows.filter((v) => cats.includes(v.categoria))
    const novaRows = porTipo(cur.vendas, ["Nova"])
    const renovRows = porTipo(cur.vendas, ["Renovação"])
    const ascRows = porTipo(cur.vendas, ["Ascensão"])
    const nova = sum(novaRows.map((v) => v.receita))
    const renov = sum(renovRows.map((v) => v.receita))
    const asc = sum(ascRows.map((v) => v.receita))
    const geralFat = nova + renov + asc
    const geralPrev = sum(prev.vendas.map((v) => v.receita))
    const wowPct = geralPrev > 0 ? ((geralFat - geralPrev) / geralPrev) * 100 : null

    // ── Closers comerciais, com meta prorrateada na semana ──
    const closers = dash.closers.slice(0, 5).map((c) => {
      const metaSemana = (METAS_CLOSER[c.name]?.faturamento ?? 0) * fatorSemana
      return {
        name: c.name,
        faturamento: c.faturamento,
        vendas: c.vendas,
        pct_meta: metaSemana > 0 ? Math.round((c.faturamento / metaSemana) * 100) : 0,
        diff_ritmo: 0,
      }
    })

    // ── CS: quem fechou renovação/ascensão na semana ──
    const csRows = [...renovRows, ...ascRows]
    const porGuardia = groupBy(csRows, (v) => {
      const n = rng(seedFrom("g" + v.id))()
      return GUARDIAS_CS[Math.floor(n * GUARDIAS_CS.length)]
    })
    const csClosers = [...porGuardia.entries()]
      .map(([name, rows]) => ({
        name,
        faturamento: sum(rows.map((v) => v.receita)),
        vendas: rows.length,
        pct_meta: 0,
        diff_ritmo: 0,
      }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 5)

    // ── Marketing e comparecimento ──
    const mkt = buildMarketingSummary(period)
    const compareceu = cur.agendamentos.filter((a) => a.compareceu).length
    const showRate =
      cur.agendamentos.length > 0 ? Math.round((compareceu / cur.agendamentos.length) * 100) : null

    const ev = buildEventosSummary(period)

    // ── KPIs do topo ──
    const volume = k.volume_vendas
    const kpis = [
      {
        l: "Faturamento geral",
        v: fmtMoney(geralFat),
        delta: wowPct != null ? Number(wowPct.toFixed(1)) : null,
        sub: "vs. semana anterior",
        ok: wowPct == null || wowPct >= 0,
      },
      { l: "Vendas novas", v: String(volume), delta: null, sub: "comercial", ok: true },
      { l: "Agendamentos", v: String(k.total_agendamentos), delta: null, sub: "na semana", ok: true },
      {
        l: "Ticket médio",
        v: volume > 0 ? fmtMoney(Math.round(nova / volume)) : "—",
        delta: null,
        sub: "por venda nova",
        ok: true,
      },
    ]

    // ── Alertas derivados de sinal, não fixos ──
    const alertas: { color: string; text: string }[] = []
    if (wowPct != null && wowPct < 0)
      alertas.push({
        color: "#f59e0b",
        text: `Faturamento geral ${wowPct.toFixed(1).replace(".", ",")}% vs. semana anterior — abaixo do ritmo.`,
      })
    if (showRate != null && showRate < 60 && cur.agendamentos.length > 0)
      alertas.push({
        color: "#ef4444",
        text: `Show rate de ${showRate}% (${compareceu}/${cur.agendamentos.length} agendamentos) — atenção ao comparecimento.`,
      })
    const semMeta = closers.filter((c) => c.pct_meta > 0 && c.pct_meta < 80)
    if (semMeta.length)
      alertas.push({
        color: "#f59e0b",
        text: `${semMeta.length} closer(s) abaixo de 80% da meta semanal: ${semMeta.map((c) => c.name).join(", ")}.`,
      })
    if (!alertas.length)
      alertas.push({
        color: "#22c55e",
        text: "Sem alertas críticos na semana — métricas dentro do esperado.",
      })

    return NextResponse.json({
      periodo: { label, start: w.start, end: w.end },
      kpis,
      closers,
      alertas,
      proximas: [
        "Revisar propostas quentes paradas há +48h.",
        "1:1 com closers abaixo do ritmo da semana.",
        "Conferir leads MQL sem contato inicial.",
      ],
      show_rate: showRate ?? 0,
      leads: k.total_leads,
      mql: k.total_mql,
      funil_conv: `${k.taxa_conversao.toFixed(1)}%`,
      geral: {
        faturamento: geralFat,
        delta_pct: wowPct,
        nova,
        renovacao: renov,
        ascensao: asc,
        ingressos: 0,
      },
      cs: {
        renovacoes_n: renovRows.length,
        renovacoes_v: renov,
        ascensoes_n: ascRows.length,
        ascensoes_v: asc,
        closers: csClosers,
      },
      marketing: {
        spend: mkt.total_investido,
        leads_pagos: mkt.leads_ads,
        cpl: mkt.cpl_medio,
        mql: k.total_mql,
      },
      eventos: {
        ingressos_ytd: ev.eventos_realizados_ytd,
        receita_ytd: ev.receita_ytd,
        ultimo: ev.proximo_evento,
      },
      _source: {
        comercial: "dataset sintético (demo)",
        cs: "dataset sintético — Renovação + Ascensão",
        marketing: "campanhas sintéticas",
        eventos: "dataset sintético",
      },
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
