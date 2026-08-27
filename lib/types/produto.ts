/**
 * Produtos canônicos Órbita — 3 tiers oficiais (validado pela diretoria
 * em 2026-06-03):
 *
 *   PDA STARTER · PDA PRO · AUR
 *
 * O banco recebe variações: case-mismatch, modalidades como
 * "Mentoria Anual" (= renovação PDA PRO), "Aurora" (= AUR), etc.
 * `canonicalizarProduto()` resolve tudo pra um dos 3 — ou null se
 * for lixo / não-identificado.
 */

export const PRODUTOS_CANONICOS = ["PDA STARTER", "PDA PRO", "AUR"] as const
export type ProdutoCanonico = (typeof PRODUTOS_CANONICOS)[number]

function normalizar(s: string | null | undefined): string {
  if (!s) return ""
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
}

/**
 * Mapeamento exato (após normalização) → produto canônico.
 * Inclui modalidades de renovação que tecnicamente são PDA PRO:
 *   - "Mentoria Anual" e "Mentoria Semestral" são RENOVAÇÕES PDA PRO
 *   - "Semestral antecipada" idem (pagamento antecipado de PRO)
 */
const PRODUTO_ALIASES: Record<string, ProdutoCanonico> = {
  // PDA STARTER
  "pda starter": "PDA STARTER",
  "starter": "PDA STARTER",

  // PDA PRO + modalidades de renovação PRO
  "pda pro": "PDA PRO",
  "pro": "PDA PRO",
  "mentoria anual": "PDA PRO",
  "mentoria semestral": "PDA PRO",
  "semestral antecipada": "PDA PRO",
  "mentoria": "PDA PRO",

  // AUR
  "atm": "AUR",
  "aurora": "AUR",
}

/**
 * Retorna o produto canônico ou null se não identificado.
 *
 *   "PDA Pro"             → "PDA PRO"
 *   "Aurora"           → "AUR"
 *   "Mentoria Anual"      → "PDA PRO"
 *   "Opção 1"             → null
 */
export function canonicalizarProduto(
  nome: string | null | undefined
): ProdutoCanonico | null {
  const n = normalizar(nome)
  if (!n) return null
  return PRODUTO_ALIASES[n] ?? null
}
