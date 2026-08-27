/**
 * Tipos canônicos de categoria comercial — mirror de api/_lib/categorias.py
 * Mantenha em sync com o módulo Python.
 *
 * Fonte: docs/levantamento_preprocessamento_areas.md (v7).
 */

/** Escada de tiers do produto: Starter < PRO < AUR. */
export const TIER = {
  STARTER: "Starter",
  PRO: "PRO",
  AUR: "AUR",
} as const
export type Tier = (typeof TIER)[keyof typeof TIER]

/** 3 categorias canônicas que somam ao faturamento do mês. */
export const CATEGORIA = {
  AQUISICAO: "Aquisicao",
  RENOVACAO: "Renovacao",
  ASCENSAO: "Ascensao",
} as const
export type Categoria = (typeof CATEGORIA)[keyof typeof CATEGORIA]

/** Lente derivada: natureza econômica do faturamento. */
export const NATUREZA = {
  NOVO: "Novo",             // AQUISICAO + ASCENSAO
  RECORRENTE: "Recorrente", // RENOVACAO
} as const
export type Natureza = (typeof NATUREZA)[keyof typeof NATUREZA]

/** Spec das 5 categorias fechadas de tipo_venda. */
export interface TipoVendaSpec {
  label: string
  substrings: readonly string[]
  categoria: Categoria
  tier_origem: Tier | null
  tier_destino: Tier
}

// Ordem CRÍTICA: PDA antes de AUR, e padrões mais específicos primeiro.
// Match usa word-boundary (regex) — evita 'nova' bater em 'renovacao'.
export const TIPOS_VENDA: readonly TipoVendaSpec[] = [
  {
    label: "Nova Venda PDA Starter/PRO",
    // Inclui labels curtas do hub view ('nova', 'nova venda') + formas longas.
    substrings: [
      "nova venda pda", "nova venda starter", "nova venda pro",
      "nova venda", "nova",
    ],
    categoria: CATEGORIA.AQUISICAO,
    tier_origem: null,
    tier_destino: TIER.PRO,
  },
  {
    label: "Ascensao StarterPRO (Ascensao PDA)",
    // 'migração pda pro' = alias legado Zoho
    substrings: [
      "ascensao pda", "ascensão pda",
      "starter pro", "starter→pro", "starter->pro",
      "migração pda", "migracao pda",
    ],
    categoria: CATEGORIA.ASCENSAO,
    tier_origem: TIER.STARTER,
    tier_destino: TIER.PRO,
  },
  {
    label: "Ascensao PROATM (Ascensao AUR)",
    // 'ascensao' / 'ascensão' sozinho = catch-all default AUR
    substrings: [
      "ascensao atm", "ascensão atm",
      "pro atm", "pro→atm", "pro->atm",
      "ascensao", "ascensão",
    ],
    categoria: CATEGORIA.ASCENSAO,
    tier_origem: TIER.PRO,
    tier_destino: TIER.AUR,
  },
  {
    label: "Renovacao AUR",
    substrings: ["renovacao atm", "renovação atm"],
    categoria: CATEGORIA.RENOVACAO,
    tier_origem: TIER.AUR,
    tier_destino: TIER.AUR,
  },
  {
    label: "Renovacao Mentoria",
    // 'renovacao' / 'renovação' sozinho = catch-all default Mentoria/PRO
    substrings: [
      "renovacao mentoria", "renovação mentoria",
      "renovacao pro", "renovação pro",
      "renovacao", "renovação",
    ],
    categoria: CATEGORIA.RENOVACAO,
    tier_origem: TIER.PRO,
    tier_destino: TIER.PRO,
  },
] as const

// Cache de regex compilados — evita recriar a cada match.
const _PATTERN_CACHE = new Map<string, RegExp>()
function _matches(sub: string, normalized: string): boolean {
  let pat = _PATTERN_CACHE.get(sub)
  if (!pat) {
    const esc = sub.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    // Word boundary manual: lookbehind/ahead negativos pra não-word chars
    // (compatível com unicode acentuado). `iu` flags.
    pat = new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, "iu")
    _PATTERN_CACHE.set(sub, pat)
  }
  return pat.test(normalized)
}

/** Roteamento canônico (§1.1 do doc). Retorna null se não casar.
 *  Usa word-boundary — 'nova' NÃO bate em 'renovacao'. */
export function roteia(tipoVenda: string | null | undefined): Categoria | null {
  const n = (tipoVenda ?? "").trim().toLowerCase()
  if (!n) return null
  for (const spec of TIPOS_VENDA) {
    for (const sub of spec.substrings) {
      if (_matches(sub, n)) return spec.categoria
    }
  }
  return null
}

/** Lente derivada: Categoria → Natureza. */
export function naturezaDe(cat: Categoria): Natureza {
  if (cat === CATEGORIA.AQUISICAO || cat === CATEGORIA.ASCENSAO) return NATUREZA.NOVO
  return NATUREZA.RECORRENTE
}

/** True se `para` é superior a `de` na escada de tiers. */
export function subiuTier(de: Tier, para: Tier): boolean {
  const rank: Record<Tier, number> = { Starter: 0, PRO: 1, AUR: 2 }
  return rank[para] > rank[de]
}

/** Cores semânticas pra UI (verde=novo, azul=recorrente). */
export const NATUREZA_COLOR: Record<Natureza, string> = {
  Novo: "emerald",
  Recorrente: "sky",
}

export const CATEGORIA_COLOR: Record<Categoria, string> = {
  Aquisicao: "emerald",
  Ascensao: "amber",
  Renovacao: "sky",
}

/** Labels human-readable em PT-BR (sem acento no enum, com acento na UI). */
export const CATEGORIA_LABEL: Record<Categoria, string> = {
  Aquisicao: "Aquisição",
  Renovacao: "Renovação",
  Ascensao: "Ascensão",
}

export const NATUREZA_LABEL: Record<Natureza, string> = {
  Novo: "Novo",
  Recorrente: "Recorrente",
}
