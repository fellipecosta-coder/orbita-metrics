/**
 * Configuração centralizada — SINGLE SOURCE OF TRUTH
 * Importado por API e frontend. Elimina duplicação.
 *
 * Metas de faturamento: endpoint _resolveMeta() tenta a tabela `metas` do Supabase
 * antes de usar os valores daqui. Inserir na tabela é preferível a editar o código.
 * Atualizar os campos abaixo até o dia 1 de cada mês como fallback de segurança.
 */

// ── Metas Mensais (Julho 2026) ────────────────────────────────────────
// Atualizar aqui até o dia 1 de cada mês. Reflete em todo o sistema.
// Faturamento espelhado na tabela `metas` (migration 026_metas_comercial_julho_2026.sql).

export const METAS_SQUAD = {
  faturamento: 2_400_000,   // Receita
  leads: 1_800,
  leads_validos: 1_500,     // Leads trabalháveis
  mqls: 600,
  agendamentos: 240,
  vendas: 90,
  ticket_medio: 26_000,     // TM
} as const

// 4 SDRs (Julho 2026). SDR NÃO tem meta de fechamento (quem fecha é o closer) —
// KPI do SDR = agendamentos + faturamento atribuído. Soma: agend 240 = squad.
export const METAS_SDR: Record<string, { agendamentos: number; faturamento: number }> = {
  "Ana Carolina":      { agendamentos: 72, faturamento: 850_000 }, // Sênior · Motor de valor (KPI primário)
  "Vitória Camargo":    { agendamentos: 90, faturamento: 600_000 },   // Motor de volume
  "Bianca Teixeira": { agendamentos: 44, faturamento: 200_000 },   // Júnior
  "Fernanda Teixeira":    { agendamentos: 34, faturamento: 115_000 },   // Júnior
}

// 4 Closers (Julho 2026). Soma: fech 90 / faturamento 2.400.000 = squad meta.
export const METAS_CLOSER: Record<string, { faturamento: number; fechamentos: number }> = {
  "Helena Bracco":       { faturamento: 721_000, fechamentos: 28 },
  "Marina Rocha":     { faturamento: 643_000, fechamentos: 23 },
  "Julia Rocha":    { faturamento: 578_000, fechamentos: 23 },
  "João Pedro Nunes": { faturamento: 458_000, fechamentos: 16 },
}

// ── Normalização de Nomes ────────────────────────────────────────────
// Chave: variante encontrada na planilha (lowercase, trimmed)
// Valor: nome canônico que aparece nos rankings e metas

export const SDR_ALIASES: Record<string, string> = {
  "vitoria aguiar":          "Vitória Camargo",
  "vitória aguiar":          "Vitória Camargo",
  "vitoria de aguiar camargo": "Vitória Camargo",
  "vitoria camargo":         "Vitória Camargo",
  "vitoria nogueira":        "Vitória Nogueira",
  "vitória nogueira":        "Vitória Nogueira",
  "julia rocha":          "Julia Rocha",
  "júlia rocha":          "Julia Rocha",
  "livia souza":            "Lívia Souza",
  "lívia souza":            "Lívia Souza",
  "ana carolina":           "Ana Carolina",
  "fabiola souza":          "Fabiana Souto",
  "fabíola souza":          "Fabiana Souto",
  "fernanda teixeira":         "Fernanda Teixeira",
  "bianca teixeira":      "Bianca Teixeira",
  "bianca":            "Bianca Teixeira",
}

// ── Normalização de Produtos ─────────────────────────────────────────
// Chave: variante (lowercase). Valor: nome canônico.

export const PRODUCT_ALIASES: Record<string, string> = {
  "pda pro":     "PDA Pro",
  "pda PRO":     "PDA Pro",
  "pda starter": "PDA Starter",
  "pda STARTER": "PDA Starter",
  "atm":         "AUR",
}

// ── Cache TTL ────────────────────────────────────────────────────────
export const CACHE_TTL_SECONDS = 900 // 15 minutos
