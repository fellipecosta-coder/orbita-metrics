// Payload de /api/produto — saúde da base de clientes (CS) e receita recorrente.
//
// Fork de portfólio: em produção esta view cruzava duas bases (o hub comercial
// e uma Supabase separada de produto, com `profiles` e `health_scores`). Aqui a
// carteira sintética é derivada do histórico acumulado de vendas do dataset.

import type { Period } from "./aggregate"
import { slice, sum, groupBy, previousPeriod, round } from "./aggregate"
import { rng, seedFrom, weighted } from "./rng"
import { PRODUTOS } from "./dataset"

const DIMENSOES = ["whats", "hotspot", "encontros", "financeiro", "plataforma", "area_membros"] as const

export const GUARDIAS_CS = [
  "Amanda Bertoldi", "Ane Carolina", "Bruna Antunes", "Camila Kuhn",
  "Estefany Aragão", "Fernanda Pilon", "Isabelle Mendes", "Jamilly Serrão",
  "Larissa Vidal", "Mayra Otero", "Meena Eloá Serrato", "Priscilla Rangel",
  "Tainara Custódio", "Tâmara Salgado", "Viviane Rios", "Águeda Dorneles",
  "Tati Del Rio", "Talita Marques",
] as const

const NOMES_BASE = ["Aline","Bruna","Carla","Daniela","Eliane","Fabiana","Gabriela","Helena","Isabel",
  "Joana","Karina","Lorena","Mariana","Natália","Olívia","Paula","Renata","Sofia","Tatiana","Vanessa"]
const SOBRE = ["Almeida","Barros","Cardoso","Dias","Esteves","Freire","Gomes","Lima","Moraes","Neves",
  "Pacheco","Queiroz","Ramos","Souza","Teles","Vieira"]

function bucket(score: number): "critico" | "atencao" | "medio" | "saudavel" {
  if (score <= 30) return "critico"
  if (score <= 50) return "atencao"
  if (score <= 70) return "medio"
  return "saudavel"
}

export function buildProduto(period: Period) {
  const cur = slice(period)
  const prevP = previousPeriod(period)
  const prev = slice(prevP)
  const hist = slice({ start: "2000-01-01", end: period.end, label: "acumulado" })

  // ── Carteira ativa: acumulado de vendas novas, menos churn implícito ──
  const novasHist = hist.vendas.filter((v) => v.categoria === "Nova")
  const baseAtiva = round(novasHist.length * 0.78)

  const next = rng(seedFrom("cs" + period.end))
  const profiles = Array.from({ length: baseAtiva }, (_, i) => {
    const produto = weighted(next(), PRODUTOS, [52, 22, 16, 10])
    const score = Math.max(4, Math.min(98, Math.round(22 + next() * 72)))
    return {
      id: `P-${i}`,
      name: `${NOMES_BASE[Math.floor(next() * NOMES_BASE.length)]} ${SOBRE[Math.floor(next() * SOBRE.length)]}`,
      produto,
      score,
      onboarding_step: Math.floor(next() * 4),
      breakdown: Object.fromEntries(
        DIMENSOES.map((d) => [d, Math.max(0, Math.min(100, Math.round(score + (next() - 0.5) * 34)))]),
      ) as Record<string, number>,
      calculated_at: new Date(Date.now() - Math.floor(next() * 9) * 86400000).toISOString(),
    }
  })

  // ── Distribuição de risco ──
  const dist = { critico: 0, atencao: 0, medio: 0, saudavel: 0 }
  for (const p of profiles) dist[bucket(p.score)]++
  const scoreAvg = profiles.length > 0 ? sum(profiles.map((p) => p.score)) / profiles.length : 0

  const dimAvgs = DIMENSOES.map((d) => ({
    dimensao: d,
    media: profiles.length > 0 ? +(sum(profiles.map((p) => p.breakdown[d])) / profiles.length).toFixed(1) : 0,
    n: profiles.length,
  })).sort((a, b) => a.media - b.media) // pior primeiro

  const emRisco = profiles
    .filter((p) => p.score <= 30)
    .sort((a, b) => a.score - b.score)
    .slice(0, 25)
    .map((p) => ({
      mentee_id: p.id,
      nome: p.name,
      produto: p.produto,
      score: p.score,
      calculated_at: p.calculated_at,
      breakdown: p.breakdown,
    }))

  // ── Onboarding ──
  const onbDist: Record<string, number> = { "0": 0, "1": 0, "2": 0, "3+": 0 }
  for (const p of profiles) {
    const s = p.onboarding_step
    if (s === 0) onbDist["0"]++
    else if (s === 1) onbDist["1"]++
    else if (s === 2) onbDist["2"]++
    else onbDist["3+"]++
  }
  const onbAvg = profiles.length > 0 ? sum(profiles.map((p) => p.onboarding_step)) / profiles.length : 0
  const onbCompleted = onbDist["3+"]

  // ── Receita CS no período ──
  const renovacoes = cur.vendas.filter((v) => v.categoria === "Renovação")
  const ascensoes = cur.vendas.filter((v) => v.categoria === "Ascensão")
  const novos = cur.vendas.filter((v) => v.categoria === "Nova")
  const totalMontante = sum([...renovacoes, ...ascensoes].map((v) => v.receita))
  const prevMontante = sum(
    prev.vendas.filter((v) => v.categoria !== "Nova").map((v) => v.receita),
  )

  // Guardiãs CS que mais renovaram no período.
  const csRows = [...renovacoes, ...ascensoes]
  const porGuardia = groupBy(csRows, (v) => {
    const n = rng(seedFrom("g" + v.id))()
    return GUARDIAS_CS[Math.floor(n * GUARDIAS_CS.length)]
  })
  const top_closers_cs = [...porGuardia.entries()]
    .map(([nome, rows]) => ({ nome, qtd: rows.length, montante: sum(rows.map((v) => v.receita)) }))
    .sort((a, b) => b.montante - a.montante)
    .slice(0, 10)

  const porProduto = groupBy(profiles, (p) => p.produto)

  return {
    period,
    previous_period: prevP,
    cs: {
      base_ativa: baseAtiva,
      total_profiles: profiles.length,
      score_medio: +scoreAvg.toFixed(1),
      mentees_avaliadas: profiles.length,
      distribuicao_risco: dist,
      pct_em_risco:
        profiles.length > 0
          ? +(((dist.critico + dist.atencao) / profiles.length) * 100).toFixed(1)
          : 0,
      dimensoes: dimAvgs,
      em_risco: emRisco,
    },
    onboarding: {
      media_step: +onbAvg.toFixed(1),
      completados: onbCompleted,
      pct_completado: profiles.length > 0 ? +((onbCompleted / profiles.length) * 100).toFixed(1) : 0,
      distribuicao: onbDist,
    },
    base_por_produto: [...porProduto.entries()]
      .map(([produto, rows]) => ({ produto, qtd: rows.length }))
      .sort((a, b) => b.qtd - a.qtd),
    receita: {
      montante_total: totalMontante,
      cash_total: sum([...renovacoes, ...ascensoes].map((v) => v.cash)),
      delta_montante_pct: prevMontante > 0 ? (totalMontante - prevMontante) / prevMontante : null,
      delta_cash_pct: null,
      qtd_novos: novos.length,
      qtd_renovacoes: renovacoes.length,
      qtd_ascensoes: ascensoes.length,
      montante_novos: sum(novos.map((v) => v.receita)),
      montante_renovacoes: sum(renovacoes.map((v) => v.receita)),
      montante_ascensoes: sum(ascensoes.map((v) => v.receita)),
      taxa_renovacao_aprox:
        baseAtiva > 0 ? +((renovacoes.length / baseAtiva) * 100).toFixed(1) : 0,
    },
    top_closers_cs,
    _source: {
      receita_periodo: "dataset sintético (Renovação + Ascensão)",
      cs_health: "carteira sintética derivada do histórico de vendas novas",
      gaps: [
        "Demo pública: churn e LTV não são simulados — a UI mostra '—' nesses campos.",
      ],
    },
  }
}
