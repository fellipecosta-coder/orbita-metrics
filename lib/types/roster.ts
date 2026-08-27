/**
 * Roster canônico Órbita — mirror de api/_lib/roster.py (Anexo A do spec v1.0).
 * Sincronize manualmente quando alterar a versão Python.
 */

/** §A.1 — Closers de Aquisição (4 nomes canônicos). Allowlist para atribuição. */
export const CLOSERS_AQUISICAO = [
  "Helena Bracco",
  "João Pedro Nunes",
  "Marina Rocha",
  "Júlia Rocha",
] as const

/** Aliases — formas curtas que o CRM Zoho usa em ~52% das vendas (descoberto
 *  via `scripts/build_facts.py`). Forma normalizada → nome canônico. */
export const CLOSER_ALIASES: Record<string, string> = {
  helena: "Helena Bracco",
  marina: "Marina Rocha",
  julia: "Júlia Rocha",
  "joao pedro": "João Pedro Nunes",
}

/** §A.2 — SDRs (topo de funil). */
export const SDRS = [
  "Bianca Teixeira",
  "Fernanda Teixeira",
  "Carol Prado",
  "Vitória Camargo",
  "Alice Moreno",
  "Luana Freitas",
  "Ana Carolina",   // SDR — distinta da "Ane Carolina" do CS (homônima)
] as const

/** Aliases de SDR — grafias longas/variantes da planilha → nome canônico.
 *  Chaves em lowercase sem acento (normalizar() já trata antes do lookup).
 */
export const SDR_ALIASES: Record<string, string> = {
  // Vitória Camargo — múltiplas grafias encontradas na planilha e no Slack
  "vitoria de aguiar camargo": "Vitória Camargo",
  "vitoria de aguiar":        "Vitória Camargo",
  "vitoria aguiar":           "Vitória Camargo",
  "vitoria camargo":          "Vitória Camargo",
}

/** §A.3 — Liderança. */
export const LIDERANCA = [
  "Rafael Duarte",
  "Rafael Tomé",
  "Diego Salles",
  "Otávio Reis",
] as const

/** §A.6 — Ex-membros (relevantes em dados antigos). */
export const EX_CLOSERS = [
  "Beatriz Kohl",
  "Letícia Andrade",  // saiu 2025-12, manter histórico
  "Camila Serra",   // ex-closer comercial (≠ Camila Kuhn que é CS ativa)
] as const
export const EX_SDRS = ["Vitória Nogueira", "Lívia Souza"] as const  // Lívia saiu da empresa 2026-06

/** §A.4 — Guardiãs CS (lista oficial validada pela diretoria 2026-06-03). */
export const GUARDIAS_MENTORIA = [
  "Amanda Bertoldi", "Ane Carolina", "Bruna Antunes", "Camila Kuhn",
  "Estefany Aragão", "Fernanda Pilon", "Isabelle Mendes",
  "Jamilly Serrão", "Larissa Vidal", "Mayra Otero",
  "Meena Eloá Serrato", "Priscilla Rangel", "Tainara Custódio",
  "Tâmara Salgado", "Viviane Rios",
] as const

export const GUARDIAS_ATM = [
  "Águeda Dorneles", "Tati Del Rio", "Talita Marques",
] as const

export const GUARDIAS_CS = [
  ...GUARDIAS_MENTORIA,
  ...GUARDIAS_ATM,
  "Celina",
] as const

// NOTA: Camila Serra (ex-closer) ≠ Camila Kuhn (CS ativa) — pessoas distintas
export const GUARDIA_ALIASES: Record<string, string> = {
  talita: "Talita Marques",
  águeda: "Águeda Dorneles",
  agueda: "Águeda Dorneles",
  "meena serrato": "Meena Eloá Serrato",
}

/** Conta institucional do Zoho — não é closer humano. */
export const CLOSER_INSTITUCIONAL = ["Órbita Suporte"] as const

/** Compat */
export const GUARDIAS_CONHECIDOS = GUARDIAS_CS

export type Papel = "closer" | "sdr" | "lideranca" | "guardia" | "ex" | "institucional"

function normalizar(s: string | null | undefined): string {
  if (!s) return ""
  return s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
}

const _CLOSERS = new Set([
  ...CLOSERS_AQUISICAO.map(normalizar),
  ...Object.keys(CLOSER_ALIASES), // aliases já estão normalizados
])
const _SDRS = new Set([
  ...SDRS.map(normalizar),
  ...Object.keys(SDR_ALIASES), // aliases já normalizados
])
const _LIDERANCA = new Set(LIDERANCA.map(normalizar))
const _EX_CLOSERS = new Set(EX_CLOSERS.map(normalizar))
const _EX_SDRS = new Set(EX_SDRS.map(normalizar))
const _GUARDIAS = new Set([
  ...GUARDIAS_CS.map(normalizar),
  ...Object.keys(GUARDIA_ALIASES),
])
const _INSTITUCIONAL = new Set(CLOSER_INSTITUCIONAL.map(normalizar))

export function ehCloserAquisicao(
  nome: string | null | undefined,
  opts: { incluirEx?: boolean } = {}
): boolean {
  const n = normalizar(nome)
  if (!n) return false
  if (_CLOSERS.has(n)) return true
  if (opts.incluirEx && _EX_CLOSERS.has(n)) return true
  return false
}

export function ehSdr(
  nome: string | null | undefined,
  opts: { incluirEx?: boolean } = {}
): boolean {
  const n = normalizar(nome)
  if (!n) return false
  if (_SDRS.has(n)) return true
  if (opts.incluirEx && _EX_SDRS.has(n)) return true
  return false
}

export function ehGuardia(nome: string | null | undefined): boolean {
  const n = normalizar(nome)
  return !!n && _GUARDIAS.has(n)
}

export function ehInstitucional(nome: string | null | undefined): boolean {
  const n = normalizar(nome)
  return !!n && _INSTITUCIONAL.has(n)
}

/**
 * Retorna o nome canônico do closer (resolvendo aliases) se for um
 * closer válido (oficial ou ex). Retorna null caso contrário.
 *
 * Ex: "helena" → "Helena Bracco"
 *     "<@U085XYZ>" → null
 *     "Órbita Suporte" → null
 *     "Random" → null
 */
export function canonicalizarCloser(
  nome: string | null | undefined,
  opts: { incluirEx?: boolean } = {}
): string | null {
  const n = normalizar(nome)
  if (!n) return null
  // 1. Match direto contra os 4 canônicos
  for (const oficial of CLOSERS_AQUISICAO) {
    if (normalizar(oficial) === n) return oficial
  }
  // 2. Match contra alias normalizado
  if (CLOSER_ALIASES[n]) return CLOSER_ALIASES[n]
  // 3. Ex-closers (com flag)
  if (opts.incluirEx) {
    for (const ex of EX_CLOSERS) {
      if (normalizar(ex) === n) return ex
    }
  }
  return null
}

/**
 * Nome canônico do SDR (resolvendo aliases) se for um SDR válido. Null caso contrário.
 * Ex: "Vitoria de Aguiar Camargo" → "Vitória Camargo"; "Helena Bracco" → null (é closer).
 */
export function canonicalizarSdr(
  nome: string | null | undefined,
  opts: { incluirEx?: boolean } = {}
): string | null {
  const n = normalizar(nome)
  if (!n) return null
  for (const oficial of SDRS) {
    if (normalizar(oficial) === n) return oficial
  }
  if (SDR_ALIASES[n]) return SDR_ALIASES[n]
  if (opts.incluirEx) {
    for (const ex of EX_SDRS) {
      if (normalizar(ex) === n) return ex
    }
  }
  return null
}

export function papelDe(nome: string | null | undefined): Papel | null {
  const n = normalizar(nome)
  if (!n) return null
  if (_CLOSERS.has(n)) return "closer"
  if (_GUARDIAS.has(n)) return "guardia"   // CS antes de SDR
  if (_SDRS.has(n)) return "sdr"
  if (_LIDERANCA.has(n)) return "lideranca"
  if (_EX_CLOSERS.has(n) || _EX_SDRS.has(n)) return "ex"
  if (_INSTITUCIONAL.has(n)) return "institucional"
  return null
}
