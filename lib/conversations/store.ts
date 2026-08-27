// Persistência de conversas + mensagens em Supabase.

import { createClient } from "@supabase/supabase-js"

export interface ConversationRow {
  id: string
  user_email: string
  title: string
  archived: boolean
  message_count: number
  total_tokens_in: number
  total_tokens_out: number
  criada_em: string
  atualizada_em: string
}

export interface MessageRow {
  id: number
  conversation_id: string
  role: "user" | "assistant" | "error"
  content: string
  tool_calls: unknown
  usage: unknown
  thumbs: unknown
  model: string | null
  criado_em: string
}

function _admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function listConversations(
  userEmail: string,
  limit = 50
): Promise<ConversationRow[]> {
  const { data, error } = await _admin()
    .from("conversations")
    .select(
      "id, user_email, title, archived, message_count, total_tokens_in, total_tokens_out, criada_em, atualizada_em"
    )
    .eq("user_email", userEmail.toLowerCase())
    .eq("archived", false)
    .order("atualizada_em", { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as ConversationRow[]
}

export async function getConversation(
  id: string,
  userEmail: string
): Promise<{ conversation: ConversationRow; messages: MessageRow[] } | null> {
  const supa = _admin()
  const { data: conv } = await supa
    .from("conversations")
    .select("*")
    .eq("id", id)
    .eq("user_email", userEmail.toLowerCase())
    .maybeSingle()
  if (!conv) return null
  const { data: msgs } = await supa
    .from("conversation_messages")
    .select("*")
    .eq("conversation_id", id)
    .order("criado_em", { ascending: true })
  return {
    conversation: conv as ConversationRow,
    messages: (msgs ?? []) as MessageRow[],
  }
}

export async function createConversation(
  userEmail: string,
  title?: string
): Promise<ConversationRow> {
  const { data, error } = await _admin()
    .from("conversations")
    .insert({
      user_email: userEmail.toLowerCase(),
      title: title ?? "Nova conversa",
    })
    .select("*")
    .single()
  if (error) throw error
  return data as ConversationRow
}

export async function renameConversation(
  id: string,
  userEmail: string,
  title: string
): Promise<void> {
  const { error } = await _admin()
    .from("conversations")
    .update({ title, atualizada_em: new Date().toISOString() })
    .eq("id", id)
    .eq("user_email", userEmail.toLowerCase())
  if (error) throw error
}

export async function archiveConversation(
  id: string,
  userEmail: string
): Promise<void> {
  const { error } = await _admin()
    .from("conversations")
    .update({ archived: true })
    .eq("id", id)
    .eq("user_email", userEmail.toLowerCase())
  if (error) throw error
}

export async function appendMessage(
  conversationId: string,
  msg: {
    role: "user" | "assistant" | "error"
    content: string
    tool_calls?: unknown
    usage?: unknown
    model?: string
  }
): Promise<void> {
  const { error } = await _admin()
    .from("conversation_messages")
    .insert({
      conversation_id: conversationId,
      role: msg.role,
      content: msg.content,
      tool_calls: msg.tool_calls ?? null,
      usage: msg.usage ?? null,
      model: msg.model ?? null,
    })
  if (error) throw error
}

/** Auto-gera title a partir da 1ª pergunta — chama Claude haiku pra resumir, fallback truncar */
export async function autoTitleConversation(
  conversationId: string,
  firstQuestion: string
): Promise<void> {
  // Fallback simples: primeiros 50 chars
  const fallback = firstQuestion.slice(0, 50).trim() + (firstQuestion.length > 50 ? "…" : "")

  // Tentativa com Claude haiku se ANTHROPIC_API_KEY disponível
  let title = fallback
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const { getAnthropicProvider } = await import("@/lib/ai")
      const provider = getAnthropicProvider()
      const result = await provider.complete({
        system:
          "Você gera títulos MUITO curtos (máx 6 palavras) para conversas de uma diretoria de uma empresa de educação. Retorne APENAS o título, sem aspas, sem prefixo.",
        model: "claude-haiku-4-5",
        maxTokens: 30,
        messages: [
          {
            role: "user",
            content: `Pergunta: "${firstQuestion}"\n\nTítulo (máx 6 palavras, sem pontuação final):`,
          },
        ],
      })
      const generated = result.text.trim().replace(/^["']|["']$/g, "").replace(/\.$/, "")
      if (generated && generated.length < 80) title = generated
    } catch {
      /* mantém fallback */
    }
  }

  await _admin()
    .from("conversations")
    .update({ title })
    .eq("id", conversationId)
}

/** Top 5 perguntas únicas recentes do user (suggestions na home). */
export async function recentQuestions(
  userEmail: string,
  limit = 5
): Promise<string[]> {
  const supa = _admin()
  const { data } = await supa
    .from("conversation_messages")
    .select("content, conversation_id, conversations!inner(user_email)")
    .eq("role", "user")
    .eq("conversations.user_email", userEmail.toLowerCase())
    .order("criado_em", { ascending: false })
    .limit(50)
  if (!data) return []
  // dedupe + corta
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of data) {
    const c = (r.content as string).trim()
    const key = c.toLowerCase().slice(0, 80)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(c.length > 80 ? c.slice(0, 77) + "…" : c)
    if (out.length >= limit) break
  }
  return out
}
