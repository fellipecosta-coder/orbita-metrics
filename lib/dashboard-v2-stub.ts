// Stub temporário para endpoints que eram proxies do um dashboard gerencial legado.
// O upstream (um serviço interno legado) foi desativado em 2026-06
// — retorna 404 em todos os endpoints Python.
//
// Em vez de retornar erro, expomos um payload consistente {available:false,…}
// para que os hooks consumidores renderizem fallback gracioso.
// Migrar pra Supabase local (mesmo padrão de /api/aquisicao_global) na v2 do dashboard.

import { NextResponse } from "next/server"

export function stubUnavailable(endpoint: string) {
  return NextResponse.json(
    {
      available: false,
      reason: "Em manutenção — fonte de dados em migração",
      endpoint,
      migrated_at: null,
    },
    { status: 200, headers: { "cache-control": "public, max-age=60" } }
  )
}
