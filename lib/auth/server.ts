// Auth helper enriquecido — combina sessão Supabase Auth com tabela usuarios.

import { createServerClient } from "@supabase/ssr"
import { createClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import { DEMO, DEMO_USER } from "@/lib/demo/mode"

export type Role =
  | "admin"
  | "director"
  | "revops"
  | "comercial_chat"
  | "closer"
  | "sdr"
  | "anonymous"

export type Area = "chat" | "comercial" | "hub" | "rh" | "financeiro" | "marketing" | "monitoramento" | "executivo" | "produto" | "eventos" | "reunioes"

export interface AuthUser {
  id: string
  email: string
  nome: string
  apelido: string
  role: Role
  ativo: boolean
}

function _supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  try {
    return createClient(url, key, { auth: { persistSession: false } })
  } catch {
    // URL/credenciais inválidas (ex.: secret mal configurado no CI) — degrada
    // pra null em vez de derrubar o ProtectedLayout e toda a app.
    return null
  }
}

async function _fetchUserFromTable(email: string): Promise<Partial<AuthUser> | null> {
  const admin = _supabaseAdmin()
  if (!admin) return null
  const { data, error } = await admin
    .from("usuarios")
    .select("id, nome, apelido, role_acesso, ativo")
    .eq("email", email.toLowerCase())
    .eq("ativo", true)
    .maybeSingle()
  if (error || !data) return null
  return {
    id: data.id as string,
    email,
    nome: (data.nome as string) ?? email,
    apelido:
      (data.apelido as string) ??
      ((data.nome as string)?.split(" ")[0] ?? email),
    role: ((data.role_acesso as Role) ?? "anonymous") as Role,
    ativo: data.ativo as boolean,
  }
}

async function _touchLastLogin(email: string) {
  const admin = _supabaseAdmin()
  if (!admin) return
  try {
    await admin
      .from("usuarios")
      .update({ ultimo_login_em: new Date().toISOString() })
      .eq("email", email.toLowerCase())
  } catch {
    /* silent */
  }
}

export async function getAuthUser(): Promise<AuthUser | null> {
  // Fork de portfólio: sem banco e sem login — devolve o visitante fictício.
  if (DEMO) return DEMO_USER

  // DEV bypass: usa DEV_USER_EMAIL pra simular login real.
  // Guard com NODE_ENV pra impedir que um DEV_BYPASS_AUTH=true vazado em
  // produção desligue toda a autenticação silenciosamente.
  // PUBLIC_DEMO=true libera bypass também em produção — usar APENAS durante
  // demo/onboarding, remover quando a auth voltar.
  const devBypass =
    process.env.DEV_BYPASS_AUTH === "true" &&
    process.env.NODE_ENV !== "production"
  const publicDemo = process.env.PUBLIC_DEMO === "true"
  if (devBypass || publicDemo) {
    const email = process.env.DEV_USER_EMAIL ?? "gustavo@orbitaedu.com.br"
    const fromDb = await _fetchUserFromTable(email)
    if (fromDb) {
      return {
        id: fromDb.id ?? "dev",
        email,
        nome: fromDb.nome ?? "Dev",
        apelido: fromDb.apelido ?? "Dev",
        role: (fromDb.role as Role) ?? "admin",
        ativo: true,
      }
    }
    return {
      id: "dev",
      email,
      nome: "Dev User",
      apelido: "Dev",
      role: "admin",
      ativo: true,
    }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anon) return null

  try {
    const cookieStore = await cookies()
    const supabase = createServerClient(url, anon, {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll() {
          /* read-only */
        },
      },
    })
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user?.email) return null

    const fromDb = await _fetchUserFromTable(user.email)
    if (!fromDb) return null // logado mas não autorizado
    void _touchLastLogin(user.email)
    return {
      id: fromDb.id ?? user.id,
      email: user.email,
      nome: fromDb.nome ?? user.email,
      apelido: fromDb.apelido ?? user.email.split("@")[0],
      role: (fromDb.role as Role) ?? "anonymous",
      ativo: true,
    }
  } catch {
    return null
  }
}

export function userHasAccess(user: AuthUser | null, area: Area): boolean {
  if (!user || !user.ativo) return false
  if (user.role === "admin" || user.role === "director" || user.role === "revops") return true
  if (user.role === "comercial_chat") return ["chat", "comercial", "hub"].includes(area)
  if (user.role === "closer" || user.role === "sdr") return area === "chat"
  return false
}

/**
 * Guard pra route handlers: retorna `{ user }` ou um `Response` de erro pronto
 * pra retornar. Uso:
 *
 *   const auth = await requireRoles(["director", "revops", "admin"])
 *   if ("error" in auth) return auth.error
 *   const { user } = auth
 *   // ... user.id, user.role disponíveis
 */
export async function requireRoles(
  allowed: Role[],
  // injetável pra facilitar testes — default é a impl real
  getUser: () => Promise<AuthUser | null> = getAuthUser
): Promise<{ user: AuthUser } | { error: Response }> {
  const user = await getUser()
  if (!user) {
    return {
      error: new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    }
  }
  if (!allowed.includes(user.role)) {
    return {
      error: new Response(
        JSON.stringify({
          error: `Acesso negado: requer um dos roles ${allowed.join(", ")}`,
          your_role: user.role,
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      ),
    }
  }
  return { user }
}
