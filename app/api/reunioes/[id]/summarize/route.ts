// POST /api/reunioes/:id/summarize
//
// Gera um resumo executivo da reunião via Claude Haiku e salva em reunioes.ai_summary.
// Usa os highlights já categorizados (reunioes_pontos) — não precisa do transcript completo.
// Idempotente: pode ser chamado múltiplas vezes; sobrescreve o ai_summary anterior.

import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import Anthropic from "@anthropic-ai/sdk"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 30

interface AiSummary {
  sinal: "Fechou" | "Quente" | "Morno" | "Frio" | "No-show" | "Pendente"
  insight: string
  compromisso: string | null
  objecao_principal: string | null
  gerado_em: string
}

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase não configurado")
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  const supabase = getSupabase()

  // Busca a reunião e seus pontos
  const [reuniaoRes, pontosRes] = await Promise.all([
    supabase
      .from("reunioes")
      .select("id, nome, closer_sdr, cliente_nome, duracao_seg, data_reuniao")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("reunioes_pontos")
      .select("categoria, topico, topico_resumo, texto")
      .eq("reuniao_id", id)
      .order("timestamp_seg", { ascending: true, nullsFirst: false }),
  ])

  if (reuniaoRes.error || !reuniaoRes.data) {
    return NextResponse.json({ error: "Reunião não encontrada" }, { status: 404 })
  }

  const reuniao = reuniaoRes.data as {
    id: string; nome: string; closer_sdr: string | null
    cliente_nome: string | null; duracao_seg: number | null; data_reuniao: string
  }
  const pontos = (pontosRes.data ?? []) as {
    categoria: string; topico: string | null; topico_resumo: string | null; texto: string
  }[]

  if (pontos.length === 0) {
    return NextResponse.json(
      { error: "Sem highlights para sumarizar. Aguarde o TL;DV processar a reunião." },
      { status: 422 }
    )
  }

  // Monta texto compacto dos highlights por categoria
  const grouped: Record<string, string[]> = {}
  for (const p of pontos) {
    const cat = p.categoria || "outros"
    if (!grouped[cat]) grouped[cat] = []
    const line = p.topico_resumo || p.texto
    if (line) grouped[cat].push(line.slice(0, 200))
  }

  const highlightsText = Object.entries(grouped)
    .map(([cat, lines]) => `[${cat.toUpperCase()}]\n${lines.slice(0, 4).join("\n")}`)
    .join("\n\n")

  const prompt = `Você analisa reuniões comerciais de vendas de mentoria de harmonização facial.

REUNIÃO: "${reuniao.nome}"
Closer/SDR: ${reuniao.closer_sdr ?? "não identificado"}
Cliente: ${reuniao.cliente_nome ?? "não identificado"}
Data: ${reuniao.data_reuniao?.slice(0, 10) ?? "?"}

HIGHLIGHTS (classificados por categoria):
${highlightsText}

Com base nesses highlights, extraia:

1. sinal: estado do deal — "Fechou" (venda confirmada), "Quente" (muito provável fechar em breve), "Morno" (interessado mas indeciso), "Frio" (pouco interesse / objeção forte), "No-show" (cliente não apareceu), "Pendente" (não há informação suficiente)
2. insight: 2-3 frases diretas resumindo o que aconteceu na sessão — o perfil do cliente, a principal dor, e o estado do deal
3. compromisso: o próximo passo acordado na sessão (ex: "Enviar proposta até sexta"), ou null se não ficou claro
4. objecao_principal: a principal objeção levantada pelo cliente, ou null se não houve

Responda APENAS com JSON válido, sem explicação:
{
  "sinal": "...",
  "insight": "...",
  "compromisso": "..." ou null,
  "objecao_principal": "..." ou null
}`

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY não configurada" }, { status: 500 })
  }

  const anthropic = new Anthropic({ apiKey })

  let parsed: Omit<AiSummary, "gerado_em">
  try {
    const msg = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 512,
      messages: [{ role: "user", content: prompt }],
    })
    const text = (msg.content[0] as { type: "text"; text: string }).text
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error("Resposta não contém JSON")
    parsed = JSON.parse(jsonMatch[0])
  } catch (e) {
    return NextResponse.json(
      { error: `Haiku falhou: ${e instanceof Error ? e.message : "erro"}` },
      { status: 502 }
    )
  }

  const summary: AiSummary = {
    sinal: parsed.sinal ?? "Pendente",
    insight: parsed.insight ?? "",
    compromisso: parsed.compromisso ?? null,
    objecao_principal: parsed.objecao_principal ?? null,
    gerado_em: new Date().toISOString(),
  }

  const { error: updateError } = await supabase
    .from("reunioes")
    .update({ ai_summary: summary })
    .eq("id", id)

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 })
  }

  return NextResponse.json({ success: true, summary })
}
