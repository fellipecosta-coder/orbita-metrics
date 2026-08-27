// Parser de estrutura de resposta do assistant.
//
// Convenção (instruída pelo system prompt):
//   [tipo:number]      ← header opcional, primeira linha
//   **TL;DR: …**       ← TL;DR opcional, segunda linha em bold
//   <detalhes>         ← markdown livre
//   [followups: A | B | C]  ← chips opcional, ÚLTIMA linha
//
// O parser é tolerante: se nada disso estiver presente, retorna a
// resposta original como `body` com `kind="text"`.

export type ResponseKind =
  | "number"      // KPI principal, valor monetário/quantidade
  | "chart"       // resposta que contém gráfico
  | "comparison"  // comparação entre 2+ entidades/períodos
  | "story"       // narrativa, contexto, explicação
  | "alert"       // anomalia, risco, atenção
  | "listing"     // ranking, lista de itens
  | "text"        // fallback — texto sem tipo declarado

export interface ParsedResponse {
  kind: ResponseKind
  tldr: string | null
  body: string
  followups: string[]
}

const KIND_PATTERN = /^\s*\[\s*tipo\s*:\s*(number|chart|comparison|story|alert|listing|text)\s*\]\s*\n?/i
const TLDR_PATTERN = /^\s*\*\*\s*TL;DR\s*:?\s*(.+?)\s*\*\*\s*\n?/im
const FOLLOWUPS_PATTERN = /\n\s*\[\s*followups\s*:\s*([^\]]+)\]\s*$/i

/**
 * Strip fence global se a resposta TODA estiver envolta em ``` ... ```.
 * LLM ocasionalmente copia o exemplo do prompt com fence ao redor.
 */
function stripGlobalFence(text: string): string {
  const trimmed = text.trim()
  // ``` no início e fim, com qualquer language tag opcional
  const m = trimmed.match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n```\s*$/)
  if (m) return m[1].trim()
  return text
}

export function parseResponse(text: string): ParsedResponse {
  let kind: ResponseKind = "text"
  let body = stripGlobalFence(text ?? "")

  // 1. Extrai tipo (header)
  const kindMatch = body.match(KIND_PATTERN)
  if (kindMatch) {
    kind = kindMatch[1].toLowerCase() as ResponseKind
    body = body.replace(KIND_PATTERN, "")
  }

  // 2. Extrai TL;DR (deve vir logo após o header, mas aceita em qualquer lugar
  //    nas primeiras 3 linhas pra tolerância).
  let tldr: string | null = null
  const tldrMatch = body.match(TLDR_PATTERN)
  if (tldrMatch && body.indexOf(tldrMatch[0]) < 200) {
    tldr = tldrMatch[1].trim()
    body = body.replace(tldrMatch[0], "")
  }

  // 3. Extrai follow-ups (última linha)
  let followups: string[] = []
  const followupsMatch = body.match(FOLLOWUPS_PATTERN)
  if (followupsMatch) {
    followups = followupsMatch[1]
      .split("|")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length < 120)
      .slice(0, 5)
    body = body.replace(FOLLOWUPS_PATTERN, "")
  }

  // 4. Fallback: detecta `chart` se tem code fence ```chart
  if (kind === "text" && /```chart/.test(body)) {
    kind = "chart"
  }

  return {
    kind,
    tldr,
    body: body.trim(),
    followups,
  }
}

// Metadados visuais por tipo (cor, ícone — string emoji por simplicidade).
// Cores em rgb pra usar em backgroundColor: rgba(${rgb}, 0.1) etc.
export interface KindMeta {
  label: string
  rgb: string         // r, g, b
  icon: string        // nome do icone lucide-react (resolvido no componente)
}

export const KIND_META: Record<ResponseKind, KindMeta> = {
  number:     { label: "Número",      rgb: "16, 185, 129",  icon: "Hash" },
  chart:      { label: "Visualização", rgb: "6, 182, 212",   icon: "BarChart3" },
  comparison: { label: "Comparação",   rgb: "168, 85, 247",  icon: "GitCompareArrows" },
  story:      { label: "Análise",      rgb: "245, 158, 11",  icon: "BookOpen" },
  alert:      { label: "Atenção",      rgb: "244, 63, 94",   icon: "AlertTriangle" },
  listing:    { label: "Ranking",      rgb: "59, 130, 246",  icon: "ListOrdered" },
  text:       { label: "Resposta",     rgb: "113, 113, 122", icon: "MessageSquare" },
}
