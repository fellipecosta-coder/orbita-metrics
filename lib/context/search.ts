// Busca HÍBRIDA em business_context_docs: FTS (tsvector PT-BR) + semântica
// (embeddings Gemini via RPC pgvector), fundidas por Reciprocal Rank Fusion.
//
// Por que híbrido (benchmark de mercado pra RAG com docs corporativos):
//   - FTS acerta termos exatos / nomes próprios ("Marina", "PDA Pro", slug de métrica).
//   - Semântica acerta paráfrase / linguagem natural ("como tá a galera de vendas?"
//     casa com "performance dos closers"). As Perguntas-âncora das reuniões foram
//     feitas pra isso.
// FTS é a BASE: se o embedding da query falhar (sem GEMINI_API_KEY, timeout, etc),
// degrada pra FTS puro → zero regressão. Se ambos vazios → fallback ILIKE no título.

import { createClient } from "@supabase/supabase-js"
import type {
  ContextSearchRequest,
  ContextSearchResponse,
  ContextSearchHit,
} from "./types"

const DEFAULT_LIMIT = 5
const MAX_LIMIT = 20
const EMBED_MODEL = "gemini-embedding-001"
const RRF_K = 60

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
type Scored = { row: Row; score: number }

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

const SELECT_COLS =
  "path, title, type, domain, related_metrics, tags, content, updated_at, meeting_type, meeting_date, participants, related_people"

function _toTSQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^a-záéíóúâêôãõçà0-9_\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3)
    .map((t) => t + ":*")
    .join(" & ")
}

function _applyFilters<T>(q: T, req: ContextSearchRequest): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any = q
  if (req.type) r = r.eq("type", req.type)
  if (req.domain) r = r.eq("domain", req.domain)
  if (req.meeting_type) r = r.eq("meeting_type", req.meeting_type)
  if (req.related_person) r = r.contains("related_people", [req.related_person])
  if (req.date_from) r = r.gte("meeting_date", req.date_from)
  if (req.date_to) r = r.lte("meeting_date", req.date_to)
  return r as T
}

// ── Embedding da query (Gemini RETRIEVAL_QUERY) → literal '[...]' ou null ──
async function embedQuery(query: string): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return null
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text: query.slice(0, 4000) }] },
          taskType: "RETRIEVAL_QUERY",
        }),
        signal: AbortSignal.timeout(8000),
      },
    )
    if (!res.ok) return null
    const j = await res.json()
    const vals: number[] = j?.embedding?.values
    if (!Array.isArray(vals) || vals.length === 0) return null
    return "[" + vals.join(",") + "]"
  } catch {
    return null
  }
}

// ── FTS (tsvector) com score local (title/content/metric/recência) ──
async function _ftsSearch(req: ContextSearchRequest, limit: number): Promise<Scored[]> {
  const tsquery = _toTSQuery(req.query)
  if (!tsquery) return []
  const supabase = getSupabaseAdmin()
  let q = supabase
    .from("business_context_docs")
    .select(SELECT_COLS)
    .textSearch("content_tsv", tsquery, { config: "portuguese" })
    .limit(limit)
  q = _applyFilters(q, req)

  const { data, error } = await q
  if (error) {
    console.warn("[searchContext] FTS error:", error.message)
    return []
  }
  if (!data || data.length === 0) return []

  const tokens = req.query.toLowerCase().split(/\s+/).filter((t) => t.length >= 3)
  const scored = data.map((r) => {
    const title = (r.title ?? "").toLowerCase()
    const content = (r.content ?? "").toLowerCase()
    let score = 0
    for (const tok of tokens) {
      if (title.includes(tok)) score += 0.5
      if (content.includes(tok)) score += 0.1
    }
    if (req.related_metric && (r.related_metrics ?? []).includes(req.related_metric)) score += 0.3
    if (r.type === "reuniao" && r.meeting_date) {
      const days = Math.max(0, (Date.now() - new Date(r.meeting_date).getTime()) / 86400000)
      score += Math.max(0, 0.3 - days / 365)
    }
    return { row: r, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored
}

// ── Semântica (RPC pgvector). Filtros aplicados em app (a RPC não filtra). ──
async function _semanticSearch(req: ContextSearchRequest, limit: number): Promise<Scored[]> {
  const emb = await embedQuery(req.query)
  if (!emb) return []
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase.rpc("match_business_context", {
    query_embedding: emb,
    match_count: limit * 4, // pega mais e filtra em app
  })
  if (error) {
    console.warn("[searchContext] semantic error:", error.message)
    return []
  }
  let rows = (data ?? []) as Row[]
  if (req.type) rows = rows.filter((r) => r.type === req.type)
  if (req.domain) rows = rows.filter((r) => r.domain === req.domain)
  if (req.meeting_type) rows = rows.filter((r) => r.meeting_type === req.meeting_type)
  if (req.related_person) rows = rows.filter((r) => (r.related_people ?? []).includes(req.related_person))
  if (req.date_from) rows = rows.filter((r) => r.meeting_date && r.meeting_date >= req.date_from!)
  if (req.date_to) rows = rows.filter((r) => r.meeting_date && r.meeting_date <= req.date_to!)
  return rows.slice(0, limit).map((r) => ({ row: r, score: Number(r.similarity ?? 0) }))
}

// ── Reciprocal Rank Fusion: robusto a escalas de score incomparáveis ──
function _rrfFuse(...lists: Scored[][]): Scored[] {
  const acc = new Map<string, { row: Row; score: number }>()
  for (const list of lists) {
    list.forEach((item, rank) => {
      const path = item.row.path
      const rrf = 1 / (RRF_K + rank + 1)
      const cur = acc.get(path)
      if (cur) cur.score += rrf
      else acc.set(path, { row: item.row, score: rrf })
    })
  }
  return [...acc.values()].sort((a, b) => b.score - a.score)
}

function _toHit(row: Row, score: number, req: ContextSearchRequest): ContextSearchHit {
  const isReuniao = row.type === "reuniao" || row.type === "onboarding"
  const prefix =
    isReuniao && row.meeting_date
      ? `[${row.meeting_date}${row.meeting_type ? " · " + row.meeting_type : ""}] `
      : ""
  return {
    path: row.path,
    title: row.title,
    type: row.type as ContextSearchHit["type"],
    domain: row.domain,
    related_metrics: row.related_metrics ?? [],
    tags: row.tags ?? [],
    excerpt: prefix + _extractExcerpt(row.content ?? "", req.query),
    content: row.content ?? "",
    relevance_score: Number(score.toFixed(4)),
    updated_at: row.updated_at,
    meeting_type: row.meeting_type ?? null,
    meeting_date: row.meeting_date ?? null,
    participants: row.participants ?? null,
    related_people: row.related_people ?? null,
  }
}

export async function searchContext(
  req: ContextSearchRequest
): Promise<ContextSearchResponse> {
  if (!req.query?.trim()) {
    return { results: [], total: 0, query: req.query }
  }
  const limit = Math.min(req.limit ?? DEFAULT_LIMIT, MAX_LIMIT)

  // FTS e semântica em paralelo. Semântica degrada p/ [] se embedding falhar.
  const [fts, sem] = await Promise.all([
    _ftsSearch(req, limit * 3),
    _semanticSearch(req, limit * 3),
  ])

  if (fts.length === 0 && sem.length === 0) {
    return await _fallbackSearch(req, limit)
  }

  const fused = _rrfFuse(fts, sem).slice(0, limit)
  const results = fused.map((f) => _toHit(f.row, f.score, req))
  return { results, total: results.length, query: req.query }
}

function _extractExcerpt(content: string, query: string): string {
  const lower = content.toLowerCase()
  const tokens = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 3)
  let firstIdx = -1
  for (const t of tokens) {
    const idx = lower.indexOf(t)
    if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) firstIdx = idx
  }
  if (firstIdx === -1) {
    return content.slice(0, 200) + (content.length > 200 ? "…" : "")
  }
  const start = Math.max(0, firstIdx - 60)
  const end = Math.min(content.length, firstIdx + 200)
  return (
    (start > 0 ? "…" : "") +
    content.slice(start, end).replace(/\n+/g, " ") +
    (end < content.length ? "…" : "")
  )
}

async function _fallbackSearch(
  req: ContextSearchRequest,
  limit: number
): Promise<ContextSearchResponse> {
  const supabase = getSupabaseAdmin()
  let q = supabase
    .from("business_context_docs")
    .select(SELECT_COLS)
    .ilike("title", `%${req.query}%`)
    .limit(limit)
  q = _applyFilters(q, req)

  const { data, error } = await q
  if (error) return { results: [], total: 0, query: req.query }

  const results: ContextSearchHit[] = (data ?? []).map((r) => _toHit(r, 0.1, req))
  return { results, total: results.length, query: req.query }
}
