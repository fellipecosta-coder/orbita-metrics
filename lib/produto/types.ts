// Tipos compartilhados entre os endpoints do Hub Produto.

export interface Profile {
  id: string
  name: string | null
  produto: string | null
  oferta: string | null
  data_compra: string | null
  data_vencimento: string | null
  estagio: string | null
  guardia_cs_id: string | null
  ciclo_mentoria: number | null
  numero_ciclo: number | null
  closer: string | null
  sdr: string | null
  avg_revenue: number | null
  goal_12m: number | null
  onboarding_step: number | null
  created_at: string
  updated_at?: string | null
}

export interface VendaCS {
  id: string
  profile_id: string | null
  produto: string | null
  oferta: string | null
  tipo_venda: string | null
  closer: string | null
  montante: number | null
  receita: number | null
  data_fechamento: string | null
  metodo_pagamento: string | null
  status_pagamento: string | null
  zoho_id: string | null
}

export interface HealthScore {
  mentee_id: string
  score: number | null
  breakdown: Record<string, unknown> | null
  calculated_at: string
}

export interface Meeting {
  mentee_id: string
  cs_id: string | null
  date: string
  type: string | null
  duration_minutes: number | null
  summary: string | null
  next_steps: string | null
}

export interface Renewal {
  mentee_id: string
  cs_id: string | null
  produto: string | null
  tipo: string | null
  status: string | null
  montante: number | null
  receita: number | null
  data_renovacao: string | null
  data_vencimento: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  numero_ciclo: number | null
  produto_anterior: string | null
}

export interface FormResponse {
  id: string
  form_id: string
  data: Record<string, unknown>
  submitted_at: string
  trilha_id?: string | null
  cs_id?: string | null
}

// Estagios que compõem a CARTEIRA ATIVA (trilha ainda paga / é atendida).
// Probe 2026-05-13: 859 + 104 + 42 + 27 + 16 + 9 = 1057 perfis.
export const ESTAGIOS_ATIVOS = new Set([
  "acompanhamento",   // 859 — gestão normal
  "onboarding",       // 104 — primeiros encontros
  "venc_30",          // 12 — vencimento em 30d (ainda ativa)
  "venc_60",          // 30 — vencimento em 60d (ainda ativa)
  "ganho_renov",      // 14 — renovação fechada
  "negociacao_renov", // 12 — em negociação
  "reuniao_renov",    // 1
  "aguardando_contato", // 9
  "pausada",          // 16 — pausada temporariamente
])

// Estagio principal de carteira (pra cohort "Acompanhamento puro" quando precisar).
export const ESTAGIO_PRINCIPAL = "acompanhamento"

export const ESTAGIO_CHURN = new Set(["churn", "cancelamento"])

// Critério "Cancelamento precoce" — em dias desde data_compra.
// Sugerido na doc; user precisa confirmar. Default 60d.
export const CANCELAMENTO_PRECOCE_DIAS = 60

// Compat: nome antigo.
export const ESTAGIO_ATIVO = ESTAGIO_PRINCIPAL

// Parser robusto pra valores monetários do Órbita Forms.
// Aceita: 60000 | "60000" | "R$ 60.000,00" | "60.000,00" | 6000.50 | etc.
export function parseBRL(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v !== "string") return null
  let s = v.trim()
  if (!s) return null
  // Remove prefixos comuns
  s = s.replace(/^R\$\s*/i, "").replace(/\s+/g, "")
  // Caso "1.234,56" → "1234.56" (BRL)
  // Caso "1234.56" → "1234.56" (US)
  // Heurística: se tem vírgula, ela é decimal; pontos são milhar
  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".")
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
