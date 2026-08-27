// Cliente Supabase do Órbita Eventos (venda de ingresso via Guru).
//
// Fonte: EVENTOS_SUPABASE.guru_transactions — gross_cents, net_cents, status,
// confirmed_at, qty, event_id, product_name. Filtro canônico: status='approved'
// (mesma regra do feed Python em api/_lib/receita/sources/eventos.py).
//
// NOTA: ingresso (Guru) ≠ contrato comercial fechado no evento (Aurora/PDA).
// A página /eventos mostra os contratos auditados (lib/eventos/maio-2026.ts);
// este client cobre só a receita de ingresso B2C.

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export function eventosClient(): SupabaseClient {
  const url = process.env.EVENTOS_SUPABASE_URL
  const key = process.env.EVENTOS_SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("EVENTOS_SUPABASE_URL/KEY ausentes")
  return createClient(url, key, { auth: { persistSession: false } })
}

export interface GuruTx {
  status: string | null
  confirmed_at: string | null
  gross_cents: number | null
  qty: number | null
  event_id: string | null
  product_name: string | null
}
