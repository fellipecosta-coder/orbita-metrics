// Supabase clients pra o Hub Produto.
//
// Hub-trilha → profiles, vendas, health_scores, meetings, renewals (env PRODUTO_*)
// Órbita Forms     → forms, responses, form_events (env ORBITAFORMS_*)

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export function hubTrilhaClient(): SupabaseClient {
  const url = process.env.PRODUTO_SUPABASE_URL
  const key = process.env.PRODUTO_SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("PRODUTO_SUPABASE_URL/KEY ausentes")
  return createClient(url, key, { auth: { persistSession: false } })
}

export function orbitaFormsClient(): SupabaseClient {
  const url = process.env.ORBITAFORMS_SUPABASE_URL
  const key = process.env.ORBITAFORMS_SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("ORBITAFORMS_SUPABASE_URL/KEY ausentes")
  return createClient(url, key, { auth: { persistSession: false } })
}

// Form IDs descobertos no Discovery (Fase 1).
export const FORM_IDS = {
  nps: "4d010efb-35db-4af7-a7c1-957e72cacafa",
  csat_acompanhamento: "fad0dc07-5cdf-4aec-85b3-4eaf8950186a",
  csat_onboarding: "14ef23c4-8ab1-4944-8bb6-09e9a4f413f1",
  checkup_mensal: "27f0642c-c192-4e5a-bfff-fe13800bcbbd",
} as const

// Paginação manual: o REST do Supabase limita 1000 por request.
// `apply` recebe o builder antes do range; aplica .in/.eq/.order conforme necessário.
export async function fetchAll<T>(
  client: SupabaseClient,
  table: string,
  select: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply?: (q: any) => any,
  maxRows = 30000,
): Promise<T[]> {
  const PAGE = 1000
  const acc: T[] = []
  let offset = 0
  while (true) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = client.from(table).select(select)
    if (apply) q = apply(q)
    q = q.range(offset, offset + PAGE - 1)
    const { data, error } = (await q) as { data: T[] | null; error: unknown }
    if (error) throw error
    if (!data || data.length === 0) break
    acc.push(...data)
    if (data.length < PAGE) break
    offset += PAGE
    if (offset >= maxRows) break
  }
  return acc
}
