// Memory store v0 — fatos por usuário em Supabase.
//
// Padrão: pinned = sempre injetado. Outros = top-N por recência.
// Sem embeddings — versão futura pode adicionar `relevance(query)`.

import { createClient } from "@supabase/supabase-js"

export type FactCategory =
  | "preferencia"
  | "contexto_operacional"
  | "meta"
  | "pessoa"
  | "outro"

export interface UserFact {
  id: number
  user_email: string
  fact: string
  category: FactCategory | null
  source: "manual" | "auto"
  pinned: boolean
  archived: boolean
  created_at: string
  updated_at: string
}

function _admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function listFacts(
  userEmail: string,
  opts: { includeArchived?: boolean; limit?: number } = {}
): Promise<UserFact[]> {
  const supa = _admin()
  let q = supa
    .from("user_facts")
    .select("*")
    .eq("user_email", userEmail.toLowerCase())
    .order("pinned", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(opts.limit ?? 100)
  if (!opts.includeArchived) q = q.eq("archived", false)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as UserFact[]
}

export async function addFact(
  userEmail: string,
  fact: string,
  opts: { category?: FactCategory; pinned?: boolean; source?: "manual" | "auto" } = {}
): Promise<UserFact> {
  const { data, error } = await _admin()
    .from("user_facts")
    .insert({
      user_email: userEmail.toLowerCase(),
      fact: fact.trim(),
      category: opts.category ?? null,
      pinned: opts.pinned ?? false,
      source: opts.source ?? "manual",
    })
    .select("*")
    .single()
  if (error) throw error
  return data as UserFact
}

export async function updateFact(
  id: number,
  userEmail: string,
  patch: { fact?: string; category?: FactCategory; pinned?: boolean }
): Promise<void> {
  const { error } = await _admin()
    .from("user_facts")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_email", userEmail.toLowerCase())
  if (error) throw error
}

export async function archiveFact(id: number, userEmail: string): Promise<void> {
  const { error } = await _admin()
    .from("user_facts")
    .update({ archived: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_email", userEmail.toLowerCase())
  if (error) throw error
}

/**
 * Constrói o bloco de fatos pro system prompt do chat.
 * - Pinned: sempre.
 * - Não-pinned: top N por recência (default 20).
 * Retorna string vazia se nada. Os fatos referenciam `contexto/` quando relevantes
 * (ex: "considere meu OKR vendas_recorrentes da pasta okrs").
 */
export async function buildFactsBlock(
  userEmail: string,
  limitOther = 20
): Promise<string> {
  try {
    const facts = await listFacts(userEmail, { limit: 200 })
    if (facts.length === 0) return ""
    const pinned = facts.filter((f) => f.pinned)
    const other = facts.filter((f) => !f.pinned).slice(0, limitOther)
    const lines: string[] = []
    if (pinned.length > 0) {
      lines.push("## Fatos pinned (sempre considere)")
      pinned.forEach((f) => lines.push(`- ${f.fact}${f.category ? ` _(${f.category})_` : ""}`))
    }
    if (other.length > 0) {
      lines.push("")
      lines.push("## Fatos recentes do diretor")
      other.forEach((f) => lines.push(`- ${f.fact}${f.category ? ` _(${f.category})_` : ""}`))
    }
    return "\n\n# Memória do diretor\n\n" + lines.join("\n")
  } catch (err) {
    console.warn("[memory/store] buildFactsBlock falhou:", err)
    return ""
  }
}
