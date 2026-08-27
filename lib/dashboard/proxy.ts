// Proxy interno: chat tools → rotas REST do dashboard.
//
// Razão: o dashboard /produto, /marketing, /comercial, /sdr_chamadas já calcula
// muita coisa (carteira, churn, NPS, ROAS, qualificação) que o chat não tem como
// método YAML. Em vez de duplicar a lógica, o chat puxa direto das rotas e
// resume pra caber no contexto do Claude.

const MAX_ARRAY_ITEMS_DEFAULT = 5

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/**
 * Trunca arrays profundos pra evitar estourar o context window do LLM.
 * Mantém `kpis`, `period`, `previous_period`, deltas e campos primitivos
 * inteiros. Limita arrays a `maxItems` (default 5).
 */
export function summarizeForLLM(
  data: unknown,
  maxItems: number = MAX_ARRAY_ITEMS_DEFAULT,
  preserveKeys: Set<string> = new Set(["kpis", "period", "previous_period", "filtros", "filtro_guardia"]),
): unknown {
  if (Array.isArray(data)) {
    const truncated = data.slice(0, maxItems).map((x) => summarizeForLLM(x, maxItems, preserveKeys))
    if (data.length > maxItems) {
      truncated.push({ _truncated: `${data.length - maxItems} mais (use run_sql ou abra o dashboard pra ver)` })
    }
    return truncated
  }
  if (isPlainObject(data)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(data)) {
      if (preserveKeys.has(k)) {
        out[k] = v
        continue
      }
      out[k] = summarizeForLLM(v, maxItems, preserveKeys)
    }
    return out
  }
  return data
}

/**
 * Faz fetch SSR da rota REST do dashboard.
 *
 * baseUrl: definido em NEXT_PUBLIC_APP_URL (prod = vercel) ou
 * inferido pra localhost em dev.
 */
export async function fetchDashboardSection(
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<unknown> {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  const url = new URL(`${baseUrl}${path}`)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v))
  }
  const resp = await fetch(url.toString(), {
    headers: { "x-internal-tool": "chat-proxy" },
  })
  const json = await resp.json()
  if (!resp.ok) {
    throw new Error(
      (typeof json?.error === "string" ? json.error : `${path} retornou ${resp.status}`)
    )
  }
  return json
}
