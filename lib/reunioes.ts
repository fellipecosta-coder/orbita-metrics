import { createClient } from "@/lib/supabase/server"

export type SinalAI = "Fechou" | "Quente" | "Morno" | "Frio" | "No-show" | "Pendente"

export type Reuniao = {
  id: string
  nome: string
  data_reuniao: string
  duracao_seg: number | null
  closer_sdr: string | null
  closer_sdr_id: string | null
  cliente_nome: string | null
  cliente_email: string | null
  url_tldv: string | null
  total_pontos: number
  template: string | null
  sinal: SinalAI | null
  insight: string | null
}

export type ReuniaoPonto = {
  id: string
  reuniao_id: string
  categoria: "perfil" | "dores" | "financeiro" | "resultado" | "action" | "outros"
  topico: string | null
  topico_resumo: string | null
  texto: string
  timestamp_seg: number | null
}

export type AiSummary = {
  sinal: "Fechou" | "Quente" | "Morno" | "Frio" | "No-show" | "Pendente"
  insight: string
  compromisso: string | null
  objecao_principal: string | null
  gerado_em: string
}

export type ReuniaoDetalhe = Reuniao & {
  cliente_email: string | null
  organizador_email: string | null
  raw_payload: Record<string, unknown> | null
  transcript: { data?: Array<{ text: string; speaker: string; startTime: number }> } | null
  ai_summary: AiSummary | null
}

export type ReuniaoFiltros = {
  closerSdr?: string
  cliente?: string
  desde?: string
  ate?: string
  categoria?: ReuniaoPonto["categoria"]
}

export async function listarReunioes(
  filtros: ReuniaoFiltros = {},
  limit = 100
): Promise<Reuniao[]> {
  const supabase = await createClient()
  let q = supabase
    .from("reunioes")
    .select(
      "id, nome, data_reuniao, duracao_seg, closer_sdr, closer_sdr_id, cliente_nome, cliente_email, url_tldv, total_pontos, template, ai_summary"
    )
    .order("data_reuniao", { ascending: false })
    .limit(limit)

  if (filtros.closerSdr) q = q.eq("closer_sdr", filtros.closerSdr)
  if (filtros.cliente) q = q.ilike("cliente_nome", `%${filtros.cliente}%`)
  if (filtros.desde) q = q.gte("data_reuniao", filtros.desde)
  if (filtros.ate) q = q.lte("data_reuniao", filtros.ate)

  const { data, error } = await q
  if (error) throw error
  return ((data ?? []) as (Omit<Reuniao, "sinal" | "insight"> & { ai_summary: { sinal?: SinalAI; insight?: string } | null })[]).map((r) => ({
    ...r,
    sinal: r.ai_summary?.sinal ?? null,
    insight: r.ai_summary?.insight ?? null,
  }))
}

export async function obterReuniao(id: string): Promise<{
  reuniao: ReuniaoDetalhe | null
  pontos: ReuniaoPonto[]
}> {
  const supabase = await createClient()
  const [reuniaoRes, pontosRes] = await Promise.all([
    supabase.from("reunioes").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("reunioes_pontos")
      .select("*")
      .eq("reuniao_id", id)
      .order("timestamp_seg", { ascending: true, nullsFirst: false }),
  ])
  if (reuniaoRes.error) throw reuniaoRes.error
  if (pontosRes.error) throw pontosRes.error
  return {
    reuniao: (reuniaoRes.data as ReuniaoDetalhe) ?? null,
    pontos: (pontosRes.data as ReuniaoPonto[]) ?? [],
  }
}

export async function listarClosersSdrs(): Promise<string[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("reunioes")
    .select("closer_sdr")
    .not("closer_sdr", "is", null)
    .order("closer_sdr")
  if (error) throw error
  const set = new Set<string>()
  for (const row of data ?? []) {
    if (row.closer_sdr) set.add(row.closer_sdr as string)
  }
  return Array.from(set).sort()
}

export function fmtDuracao(seg: number | null): string {
  if (!seg || seg <= 0) return "—"
  const total = Math.round(seg / 60)
  if (total < 60) return `${total}min`
  return `${Math.floor(total / 60)}h${String(total % 60).padStart(2, "0")}min`
}

export function fmtData(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  })
}

export const CATEGORIA_LABEL: Record<ReuniaoPonto["categoria"], string> = {
  perfil: "Perfil",
  dores: "Dores",
  financeiro: "Financeiro",
  resultado: "Resultado",
  action: "Action items",
  outros: "Outros",
}

export const CATEGORIA_ORDEM: ReuniaoPonto["categoria"][] = [
  "perfil",
  "dores",
  "financeiro",
  "resultado",
  "action",
  "outros",
]
