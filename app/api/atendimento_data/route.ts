// GET /api/atendimento_data?year=2026&month=5
// Stub que conecta o /comercial view-atendimento ao Supabase quando possível,
// retornando shape consistente pra a UI mesmo sem dados (evita NaN/undefined no client).

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

const EMPTY = {
  mode: "current_month" as const,
  period: "",
  total_leads: 0,
  com_sdr: 0,
  sem_sdr: 0,
  sem_negocio: 0,
  abordados: 0,
  nao_abordados: 0,
  agendaram: 0,
  venderam: 0,
  sem_agend_nem_venda: 0,
  sem_retorno_sdr: 0,
  mql: 0,
  funnel: [] as Array<{ stage: string; count: number }>,
  descartados: { total: 0, motivos: [] as Array<{ motivo: string; count: number }> },
  perdidos_nao_atendidos: { total: 0, top: [] as unknown[] },
  tempos: {
    criacao_1msg_mediana_h: null as number | null,
    criacao_1msg_media_h: null as number | null,
    sdr_resposta_mediana_h: null as number | null,
  },
}

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const year = parseInt(url.searchParams.get("year") ?? String(new Date().getFullYear()), 10)
  const month = parseInt(url.searchParams.get("month") ?? String(new Date().getMonth() + 1), 10)
  const period = `${year}-${String(month).padStart(2, "0")}`

  const supabase = supabaseAdmin()
  if (!supabase) {
    return NextResponse.json({ ...EMPTY, period })
  }

  // Janela do mês
  const start = `${period}-01`
  const lastDay = new Date(year, month, 0).getDate()
  const end = `${period}-${String(lastDay).padStart(2, "0")}`

  try {
    // Contagens via count exato (head: true) — evita o cap default de 1000 rows
    const [totalQ, comSdrQ, mqlQ, agendaramQ, venderamQ] = await Promise.all([
      supabase
        .from("leads")
        .select("id", { count: "exact", head: true })
        .gte("data", start)
        .lte("data", end),
      supabase
        .from("leads")
        .select("id", { count: "exact", head: true })
        .gte("data", start)
        .lte("data", end)
        .not("sdr", "is", null)
        .neq("sdr", ""),
      supabase
        .from("leads")
        .select("id", { count: "exact", head: true })
        .gte("data", start)
        .lte("data", end)
        .in("score_lead", ["Qualificado", "Muito Qualificado"]),
      supabase
        .from("agendamentos")
        .select("id", { count: "exact", head: true })
        .gte("data_agendamento", start)
        .lte("data_agendamento", end),
      supabase
        .from("vendas")
        .select("id", { count: "exact", head: true })
        .gte("data_fechamento", start)
        .lte("data_fechamento", end),
    ])
    const totalLeads = totalQ.count ?? 0
    const comSdr = comSdrQ.count ?? 0
    const mql = mqlQ.count ?? 0
    const agendaramCount = agendaramQ.count ?? 0
    const venderamCount = venderamQ.count ?? 0

    return NextResponse.json({
      ...EMPTY,
      period,
      total_leads: totalLeads,
      com_sdr: comSdr,
      sem_sdr: totalLeads - comSdr,
      mql,
      agendaram: agendaramCount,
      venderam: venderamCount,
      sem_agend_nem_venda: Math.max(0, totalLeads - agendaramCount),
      funnel: [
        { stage: "Total Leads", count: totalLeads },
        { stage: "Com SDR", count: comSdr },
        { stage: "MQL", count: mql },
        { stage: "Agendamentos", count: agendaramCount },
        { stage: "Vendas", count: venderamCount },
      ],
    })
  } catch (err) {
    console.warn("[/api/atendimento_data] erro:", err)
    return NextResponse.json({ ...EMPTY, period })
  }
}
