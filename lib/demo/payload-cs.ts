// Payloads das abas de CS (/produto): renovações a vencer, carteira, churn,
// NPS e vozes do cliente. Tudo derivado do histórico sintético de vendas.

import { slice, sum, groupBy, round } from "./aggregate"
import { rng, seedFrom, weighted } from "./rng"
import { PRODUTOS } from "./dataset"
import { GUARDIAS_CS } from "./payload-produto"

const OFERTAS = ["Anual", "Semestral", "Trimestral"] as const
const CICLOS = ["1º ciclo", "2º ciclo", "3º ciclo+"] as const
const ESTAGIOS = ["Onboarding", "Ativo", "Em risco", "Renovação em curso"] as const
const TIERS = ["Tier 1", "Tier 2", "Tier 3"] as const

const NOMES = ["Aline","Bruna","Carla","Daniela","Eliane","Fabiana","Gabriela","Helena","Isabel",
  "Joana","Karina","Lorena","Mariana","Natália","Olívia","Paula","Renata","Sofia","Tatiana","Vanessa"]
const SOBRE = ["Almeida","Barros","Cardoso","Dias","Esteves","Freire","Gomes","Lima","Moraes",
  "Neves","Pacheco","Queiroz","Ramos","Souza","Teles","Vieira"]

export interface ClienteCS {
  id: string; nome: string; produto: string; oferta: string; ciclo: string
  estagio: string; tier: string; cs_id: string; guardia: string
  valor: number; vence_em: string; dias_para_vencer: number
  inadimplente: boolean; streak: number; dias_de_carteira: number
  churned: boolean; nao_renovou: boolean
}

let _cache: { key: string; rows: ClienteCS[] } | null = null

/** Carteira sintética, memoizada por dia. */
export function carteira(): ClienteCS[] {
  const key = new Date().toISOString().slice(0, 10)
  if (_cache && _cache.key === key) return _cache.rows

  const hist = slice({ start: "2000-01-01", end: key, label: "all" })
  const novas = hist.vendas.filter((v) => v.categoria === "Nova")
  const hoje = new Date(key + "T00:00:00")

  const rows: ClienteCS[] = novas.map((v, i) => {
    const next = rng(seedFrom("cs-row-" + v.id))
    const oferta = weighted(next(), OFERTAS, [56, 30, 14])
    const meses = oferta === "Anual" ? 12 : oferta === "Semestral" ? 6 : 3
    const inicio = new Date(v.data + "T00:00:00")
    const vence = new Date(inicio)
    vence.setMonth(vence.getMonth() + meses)
    const dias = Math.round((vence.getTime() - hoje.getTime()) / 86400000)
    const churned = next() < 0.22
    const idx = Math.floor(next() * GUARDIAS_CS.length)

    return {
      id: `C-${i}`,
      nome: `${NOMES[Math.floor(next() * NOMES.length)]} ${SOBRE[Math.floor(next() * SOBRE.length)]}`,
      produto: v.produto,
      oferta,
      ciclo: weighted(next(), CICLOS, [58, 28, 14]),
      estagio: weighted(next(), ESTAGIOS, [16, 58, 14, 12]),
      tier: weighted(next(), TIERS, [24, 44, 32]),
      cs_id: `cs-${idx}`,
      guardia: GUARDIAS_CS[idx],
      valor: v.receita,
      vence_em: `${vence.getFullYear()}-${String(vence.getMonth() + 1).padStart(2, "0")}-${String(vence.getDate()).padStart(2, "0")}`,
      dias_para_vencer: dias,
      inadimplente: next() < 0.07,
      streak: Math.floor(next() * 9),
      dias_de_carteira: Math.round((hoje.getTime() - inicio.getTime()) / 86400000),
      churned,
      nao_renovou: churned && next() < 0.6,
    }
  })

  _cache = { key, rows }
  return rows
}

const ativos = () => carteira().filter((c) => !c.churned)

// ── Renovações a vencer ────────────────────────────────────────────
export function buildAVencer(guardiaFilter: string | null) {
  const hoje = new Date().toISOString().slice(0, 10)
  let rows = ativos()
  if (guardiaFilter) rows = rows.filter((c) => c.cs_id === guardiaFilter)

  const bucket = {
    vencidos: rows.filter((c) => c.dias_para_vencer < 0),
    ate_30d: rows.filter((c) => c.dias_para_vencer >= 0 && c.dias_para_vencer <= 30),
    ate_60d: rows.filter((c) => c.dias_para_vencer > 30 && c.dias_para_vencer <= 60),
    ate_90d: rows.filter((c) => c.dias_para_vencer > 60 && c.dias_para_vencer <= 90),
  }
  const val = (xs: ClienteCS[]) => sum(xs.map((c) => c.valor))

  const emJanela = [...bucket.vencidos, ...bucket.ate_30d, ...bucket.ate_60d, ...bucket.ate_90d]
  const porProduto = groupBy(emJanela, (c) => c.produto)
  const porGuardia = groupBy(emJanela, (c) => c.cs_id)

  return {
    hoje,
    total_30d: bucket.ate_30d.length,
    total_60d: bucket.ate_30d.length + bucket.ate_60d.length,
    total_90d: bucket.ate_30d.length + bucket.ate_60d.length + bucket.ate_90d.length,
    total_vencidos: bucket.vencidos.length,
    valor_30d: val(bucket.ate_30d),
    valor_60d: val(bucket.ate_30d) + val(bucket.ate_60d),
    valor_90d: val(bucket.ate_30d) + val(bucket.ate_60d) + val(bucket.ate_90d),
    valor_vencidos: val(bucket.vencidos),
    por_produto: [...porProduto.entries()]
      .map(([produto, v]) => ({ produto, qtd: v.length, valor: val(v) }))
      .sort((a, b) => b.valor - a.valor),
    por_guardia: [...porGuardia.entries()]
      .map(([cs_id, v]) => ({ cs_id, nome: v[0].guardia, qtd: v.length, valor: val(v) }))
      .sort((a, b) => b.valor - a.valor),
    buckets: {
      vencidos: bucket.vencidos.slice(0, 100),
      ate_30d: bucket.ate_30d.slice(0, 200),
      ate_60d: bucket.ate_60d.slice(0, 200),
      ate_90d: bucket.ate_90d.slice(0, 200),
    },
    filtro_guardia: guardiaFilter,
  }
}

// ── Carteira ───────────────────────────────────────────────────────
export function buildCarteira(guardiaFilter: string | null) {
  let rows = ativos()
  if (guardiaFilter) rows = rows.filter((c) => c.cs_id === guardiaFilter)

  const total = rows.length
  const conta = (p: string) => rows.filter((c) => c.produto === p).length
  const inadimplentes = rows.filter((c) => c.inadimplente)
  const streaks = rows.filter((c) => c.streak > 0)

  const dist: Record<string, number> = {}
  for (const c of rows) dist[String(c.streak)] = (dist[String(c.streak)] ?? 0) + 1

  const bd = <K extends keyof ClienteCS>(key: K) =>
    [...groupBy(rows, (c) => String(c[key])).entries()]
      .map(([k, v]) => ({ [key]: k, qtd: v.length, valor: sum(v.map((x) => x.valor)) }))
      .sort((a, b) => b.qtd - a.qtd)

  return {
    total,
    total_profiles: total,
    acompanhamento_puro: rows.filter((c) => c.estagio === "Ativo").length,
    auroras: conta("Aurora"),
    mentorias: conta("Mentoria Signature"),
    outros: total - conta("Aurora") - conta("Mentoria Signature"),
    tier: [...groupBy(rows, (c) => c.tier).entries()]
      .map(([tier, v]) => ({ tier, qtd: v.length }))
      .sort((a, b) => a.tier.localeCompare(b.tier)),
    streaks: {
      com_dado: streaks.length,
      ativas: rows.filter((c) => c.streak >= 3).length,
      media: Number((streaks.length ? sum(streaks.map((c) => c.streak)) / streaks.length : 0).toFixed(2)),
      distribuicao: dist,
    },
    inadimplencia: {
      total: inadimplentes.length,
      pct: total > 0 ? Number(((inadimplentes.length / total) * 100).toFixed(1)) : 0,
      lista: inadimplentes.slice(0, 40),
    },
    breakdown: {
      produto: bd("produto"),
      oferta: bd("oferta"),
      guardia: bd("guardia"),
      ciclo: bd("ciclo"),
      estagio: [...groupBy(rows, (c) => c.estagio).entries()]
        .map(([estagio, v]) => ({ estagio, qtd: v.length }))
        .sort((a, b) => b.qtd - a.qtd),
    },
    filtro_guardia: guardiaFilter,
  }
}

// ── Churn ──────────────────────────────────────────────────────────
export function buildChurn(guardiaFilter: string | null, precoceDias = 90) {
  let rows = carteira().filter((c) => c.churned)
  if (guardiaFilter) rows = rows.filter((c) => c.cs_id === guardiaFilter)

  const precoces = rows.filter((c) => c.dias_de_carteira <= precoceDias)
  const naoRenovaram = rows.filter((c) => c.nao_renovou)
  const porProduto = groupBy(rows, (c) => c.produto)

  return {
    filtro_guardia: guardiaFilter,
    precoce_dias: precoceDias,
    kpis: {
      churn_total: rows.length,
      churn_no_periodo: rows.length,
      precoces_total: precoces.length,
      precoces_no_periodo: precoces.length,
      nao_precoces_total: rows.length - precoces.length,
      nao_renovacao: naoRenovaram.length,
      pct_precoce: rows.length > 0 ? (precoces.length / rows.length) * 100 : 0,
    },
    breakdown_produto: [...porProduto.entries()]
      .map(([produto, v]) => ({ produto, qtd: v.length }))
      .sort((a, b) => b.qtd - a.qtd),
    itens_recentes: rows
      .sort((a, b) => a.dias_de_carteira - b.dias_de_carteira)
      .slice(0, 30),
  }
}

// ── NPS ────────────────────────────────────────────────────────────
export function buildNps() {
  const rows = ativos()
  const next = rng(seedFrom("nps" + new Date().toISOString().slice(0, 10)))

  const respostas = rows.slice(0, round(rows.length * 0.42)).map((c) => ({
    id: c.id,
    nota: weighted(next(), [10, 9, 8, 7, 6, 5, 3], [30, 24, 16, 10, 8, 7, 5]) as number,
    produto: c.produto,
    origem: next() < 0.6 ? "checkup" : "form",
  }))

  const nps = (xs: { nota: number }[]) => {
    if (!xs.length) return 0
    const prom = xs.filter((r) => r.nota >= 9).length
    const det = xs.filter((r) => r.nota <= 6).length
    return Math.round(((prom - det) / xs.length) * 100)
  }

  return {
    total_respostas_periodo: respostas.length,
    total_respostas_alltime: respostas.length,
    nps_periodo: nps(respostas),
    nps_checkup: nps(respostas.filter((r) => r.origem === "checkup")),
    nps_form_standalone: nps(respostas.filter((r) => r.origem === "form")),
    nps_alltime: nps(respostas),
    distribuicao: {
      promotores: respostas.filter((r) => r.nota >= 9).length,
      neutros: respostas.filter((r) => r.nota === 7 || r.nota === 8).length,
      detratores: respostas.filter((r) => r.nota <= 6).length,
    },
  }
}

// ── Vozes do cliente ───────────────────────────────────────────────
const COMENTARIOS = [
  ["positivo", "O acompanhamento semanal mudou meu jeito de olhar os números."],
  ["positivo", "Consegui organizar a operação em duas semanas. Valeu cada centavo."],
  ["positivo", "O material da trilha é direto ao ponto, sem enrolação."],
  ["neutro", "Bom conteúdo, mas queria mais exemplos do meu segmento."],
  ["neutro", "A plataforma funciona bem; a agenda dos encontros podia ser mais flexível."],
  ["negativo", "Demorei pra conseguir suporte quando travei no módulo 3."],
  ["negativo", "Esperava mais profundidade na parte financeira."],
  ["positivo", "A comunidade é o maior diferencial — troca real entre pares."],
  ["neutro", "Preciso de mais tempo pra avaliar o resultado."],
  ["positivo", "Recomendo. O retorno veio no segundo mês."],
] as const

export function buildVozes() {
  const rows = ativos().slice(0, 180)
  const next = rng(seedFrom("vozes" + new Date().toISOString().slice(0, 10)))

  const comentarios = rows.map((c, i) => {
    const [classificacao, texto] = COMENTARIOS[Math.floor(next() * COMENTARIOS.length)]
    return {
      id: `V-${i}`,
      texto,
      classificacao,
      source: next() < 0.55 ? "checkup" : "nps",
      produto: c.produto,
      criado_em: new Date(Date.now() - Math.floor(next() * 60) * 86400000).toISOString(),
    }
  })

  const cont = (k: "classificacao" | "source") =>
    Object.fromEntries(
      [...groupBy(comentarios, (c) => c[k]).entries()].map(([kk, v]) => [kk, v.length]),
    )

  const pos = comentarios.filter((c) => c.classificacao === "positivo").length
  return {
    stats: {
      total_comentarios: comentarios.length,
      por_classificacao: cont("classificacao"),
      por_source: cont("source"),
    },
    sintese:
      `De ${comentarios.length} comentários no período, ${Math.round((pos / comentarios.length) * 100)}% são ` +
      `positivos. Os elogios se concentram no acompanhamento próximo e na comunidade; ` +
      `as críticas apontam tempo de resposta do suporte e profundidade do módulo financeiro. ` +
      `Sinal de ação: revisar SLA de suporte no onboarding.`,
    sintese_erro: null,
    sintese_cache: true,
    comentarios: comentarios.slice(0, 120),
  }
}
