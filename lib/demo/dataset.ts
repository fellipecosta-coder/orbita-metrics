// Dataset sintético da demo pública.
//
// Gera ~18 meses de fatos comerciais (leads, agendamentos, vendas) a partir de
// um seed fixo. Não há banco: o dataset é construído uma vez por processo e
// mantido em memória (ver `getDataset`). Os números são fictícios — servem para
// exercitar a UI, não para análise.
//
// Modelo: sazonalidade semanal (seg-sex fortes, fim de semana fraco), tendência
// de crescimento leve ao longo do tempo, e ruído gaussiano por dia.

import { rng, seedFrom, weighted, gauss } from "./rng"

export const CLOSERS = ["Helena Bracco", "Marina Rocha", "Júlia Rocha", "João Pedro Nunes"] as const
export const SDRS = [
  "Ana Carolina", "Vitória Camargo", "Bianca Teixeira",
  "Fernanda Teixeira", "Alice Moreno", "Luana Freitas", "Carol Prado",
] as const

export const PRODUTOS = ["PDA Pro", "PDA Starter", "Aurora", "Mentoria Signature"] as const
const PRODUTO_W = [52, 22, 16, 10]
const TICKET: Record<string, [number, number]> = {
  "PDA Pro": [22000, 34000],
  "PDA Starter": [9000, 15000],
  Aurora: [58000, 96000],
  "Mentoria Signature": [38000, 62000],
}

export const PAGAMENTOS = ["Cartão 12x", "Cartão 6x", "PIX à vista", "Boleto parcelado"] as const
const PAGAMENTO_W = [40, 24, 26, 10]
const PCT_RECEBIDO: Record<string, number> = {
  "Cartão 12x": 0.55, "Cartão 6x": 0.72, "PIX à vista": 1.0, "Boleto parcelado": 0.48,
}

export const SCORES = ["A", "B", "C", "D"] as const
const SCORE_W = [18, 32, 34, 16]
/** Conversão lead→venda por score: A converte muito mais que D. */
const SCORE_CONV: Record<string, number> = { A: 0.19, B: 0.09, C: 0.035, D: 0.008 }

export const CATEGORIAS = ["Nova", "Renovação", "Ascensão"] as const
const CATEGORIA_W = [72, 18, 10]

export const CANAIS = ["Meta Ads", "Google Ads", "Orgânico", "Indicação", "Social Selling"] as const
const CANAL_W = [38, 18, 22, 14, 8]

const DQ_REASONS = [
  "Sem perfil (fora do ICP)", "Sem verba no momento", "Já é cliente",
  "Não respondeu após 5 tentativas", "Contato inválido", "Concorrente",
] as const
const DQ_W = [26, 24, 8, 24, 12, 6]

// Pesos de distribuição por pessoa (estáveis — geram rankings consistentes).
const CLOSER_W = [30, 27, 24, 19]
const SDR_W = [22, 19, 15, 13, 12, 10, 9]

export interface LeadRow {
  id: string; data: string; sdr: string; score: string; canal: string
  desqualificado: boolean; dq_reason: string | null; virou_mql: boolean
}
export interface AgendaRow {
  id: string; data: string; data_entrada: string; sdr: string; closer: string
  compareceu: boolean; score: string
}
export interface VendaRow {
  id: string; data: string; sdr: string; closer: string; produto: string
  categoria: string; forma_pagamento: string; canal: string; score: string
  receita: number; cash: number; nome_lead: string
  dias_negociacao: number
}

export interface Dataset {
  leads: LeadRow[]
  agendamentos: AgendaRow[]
  vendas: VendaRow[]
  /** Primeiro e último dia cobertos (ISO). */
  range: { start: string; end: string }
  generatedAt: string
}

const MESES_ATRAS = 18
const SEED_BASE = 20260827

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

/** Nome fictício de lead — combinações estáveis, nunca uma pessoa real. */
const NOMES = ["Aline","Bruno","Carla","Daniel","Elaine","Fábio","Gisele","Heitor","Ingrid","Joana",
  "Karina","Lucas","Marcela","Nádia","Otávio","Paula","Quezia","Rita","Sônia","Tiago","Úrsula","Vera"]
const SOBRENOMES = ["A.","B.","C.","D.","F.","G.","L.","M.","N.","P.","R.","S.","T.","V."]

function nomeLead(next: () => number): string {
  return `${NOMES[Math.floor(next() * NOMES.length)]} ${SOBRENOMES[Math.floor(next() * SOBRENOMES.length)]}`
}

function build(): Dataset {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const start = new Date(today)
  start.setMonth(start.getMonth() - MESES_ATRAS)
  start.setDate(1)

  const leads: LeadRow[] = []
  const agendamentos: AgendaRow[] = []
  const vendas: VendaRow[] = []

  const totalDias = Math.round((today.getTime() - start.getTime()) / 86400000)

  for (let i = 0; i <= totalDias; i++) {
    const day = addDays(start, i)
    const dISO = iso(day)
    const next = rng(seedFrom(dISO) ^ SEED_BASE)
    const dow = day.getDay()

    // Sazonalidade: seg-qui forte, sex médio, fim de semana fraco.
    const dowFactor = [0.12, 1.08, 1.14, 1.12, 1.02, 0.78, 0.15][dow]
    // Tendência: cresce ~35% ao longo da janela toda.
    const trend = 1 + 0.35 * (i / Math.max(totalDias, 1))
    const baseLeads = 62 * dowFactor * trend * Math.max(0.35, gauss(next, 1, 0.16))
    const nLeads = Math.max(0, Math.round(baseLeads))

    for (let k = 0; k < nLeads; k++) {
      const score = weighted(next(), SCORES, SCORE_W)
      const canal = weighted(next(), CANAIS, CANAL_W)
      const sdr = weighted(next(), SDRS, SDR_W)
      const desq = next() < (score === "D" ? 0.46 : score === "C" ? 0.24 : 0.11)
      leads.push({
        id: `L-${dISO}-${k}`,
        data: dISO,
        sdr, score, canal,
        desqualificado: desq,
        dq_reason: desq ? weighted(next(), DQ_REASONS, DQ_W) : null,
        virou_mql: !desq && next() < 0.42,
      })
    }

    // Agendamentos do dia: derivam dos MQLs recentes, com atraso de 1-6 dias.
    const mqlsDoDia = leads.filter((l) => l.data === dISO && l.virou_mql).length
    const nAgend = Math.round(mqlsDoDia * (0.42 + next() * 0.14))
    for (let k = 0; k < nAgend; k++) {
      const sdr = weighted(next(), SDRS, SDR_W)
      const closer = weighted(next(), CLOSERS, CLOSER_W)
      const score = weighted(next(), SCORES, SCORE_W)
      const lag = 1 + Math.floor(next() * 6)
      agendamentos.push({
        id: `A-${dISO}-${k}`,
        data: dISO,
        data_entrada: iso(addDays(day, -lag)),
        sdr, closer, score,
        compareceu: next() > 0.27, // ~27% de no-show
      })
    }

    // Vendas: conversão sobre os agendamentos que compareceram, ponderada por score.
    for (const a of agendamentos.filter((x) => x.data === dISO && x.compareceu)) {
      const convBase = SCORE_CONV[a.score] * 4.2 // agendado converte muito mais que lead cru
      if (next() > convBase) continue
      const produto = weighted(next(), PRODUTOS, PRODUTO_W)
      const [lo, hi] = TICKET[produto]
      const receita = Math.round((lo + next() * (hi - lo)) / 100) * 100
      const pagamento = weighted(next(), PAGAMENTOS, PAGAMENTO_W)
      vendas.push({
        id: `V-${dISO}-${vendas.length}`,
        data: dISO,
        sdr: a.sdr,
        closer: a.closer,
        produto,
        categoria: weighted(next(), CATEGORIAS, CATEGORIA_W),
        forma_pagamento: pagamento,
        canal: weighted(next(), CANAIS, CANAL_W),
        score: a.score,
        receita,
        cash: Math.round(receita * PCT_RECEBIDO[pagamento]),
        nome_lead: nomeLead(next),
        dias_negociacao: 1 + Math.floor(next() * 34),
      })
    }
  }

  return {
    leads, agendamentos, vendas,
    range: { start: iso(start), end: iso(today) },
    generatedAt: new Date().toISOString(),
  }
}

// ── Cache em memória ────────────────────────────────────────────────
// Construído sob demanda e reaproveitado por todo o processo. Recalcula
// apenas quando a data vira (para a demo não "congelar" no passado).

let _cache: { key: string; data: Dataset } | null = null

export function getDataset(): Dataset {
  const key = new Date().toISOString().slice(0, 10)
  if (_cache && _cache.key === key) return _cache.data
  _cache = { key, data: build() }
  return _cache.data
}
