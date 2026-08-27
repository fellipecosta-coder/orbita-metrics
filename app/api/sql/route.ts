// POST /api/sql — FALLBACK PRD §10.3.
//
// Executa SELECT arbitrário via run_metric_sql (whitelist no Postgres bloqueia
// mutações + timeout 10s). Usado pelo tool run_sql APENAS quando nenhuma outra
// tool consegue responder. Logado em query_telemetry como ação especial.
//
// Body: { sql: string, justification: string }

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getAuthUser } from "@/lib/auth/server"

const ADMIN_ROLES = ["admin", "director", "revops"] as const

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface RunSqlRequest {
  sql: string
  justification: string
}

function _supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function POST(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  if (!(ADMIN_ROLES as readonly string[]).includes(user.role)) {
    return NextResponse.json(
      { error: "Acesso negado: /api/sql requer role admin/director/revops" },
      { status: 403 }
    )
  }

  let body: RunSqlRequest
  try {
    body = (await req.json()) as RunSqlRequest
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 })
  }
  if (!body.sql || !body.justification) {
    return NextResponse.json(
      { error: "Campos obrigatórios: sql, justification" },
      { status: 400 }
    )
  }
  // Validações de superfície antes de bater no Postgres
  const upper = body.sql.trim().toUpperCase()
  if (!(upper.startsWith("SELECT") || upper.startsWith("WITH"))) {
    return NextResponse.json(
      { error: "Apenas SELECT/WITH são permitidos" },
      { status: 400 }
    )
  }
  // run_metric_sql ainda assim re-valida no PL/pgSQL — defesa em profundidade
  const t0 = Date.now()
  try {
    const supabase = _supabase()
    const { data, error } = await supabase.rpc("run_metric_sql", {
      query_sql: body.sql,
    })
    if (error) {
      return NextResponse.json(
        { error: `Postgres: ${error.message}`, justification: body.justification },
        { status: 400 }
      )
    }
    return NextResponse.json({
      rows: data ?? [],
      row_count: Array.isArray(data) ? data.length : 0,
      justification: body.justification,
      execution_ms: Date.now() - t0,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
