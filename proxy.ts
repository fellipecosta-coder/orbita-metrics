import { NextResponse, type NextRequest } from "next/server"
import { DEMO } from "@/lib/demo/mode"

// Middleware de acesso.
//
// Em produção este arquivo fazia duas coisas: (1) exigia sessão válida do
// Supabase Auth, redirecionando para /login quando ausente, e (2) checava
// permissão por área (comercial, RH, financeiro…) contra `usuarios.role_acesso`
// via a RPC `user_has_access`, mandando para /chat com `?denied=` quando negado.
//
// Neste fork de portfólio não há banco nem login: a demo é pública e todo
// visitante entra como usuário fictício de leitura (ver lib/demo/mode.ts).

export async function proxy(_request: NextRequest) {
  if (DEMO) return NextResponse.next()
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo-orbita.svg|api/).*)"],
}
