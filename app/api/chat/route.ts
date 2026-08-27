// POST /api/chat — chat analítico (SSE).
//
// Fork de portfólio: a versão de produção chamava a Claude API com um conjunto
// de tools que consultavam o banco (RAG híbrido: full-text + embeddings). Sem
// chave de API numa demo pública, este handler mantém EXATAMENTE o mesmo
// protocolo de streaming e responde a partir do dataset sintético — as
// perguntas abaixo são reconhecidas por palavra-chave.
//
// Protocolo (inalterado):
//   data: {"type":"conversation","conversation_id":"..."}
//   data: {"type":"tools_start","names":[...]}
//   data: {"type":"tools_done","results":[...]}
//   data: {"type":"text","delta":"..."}
//   data: {"type":"done","tool_calls":[...],"usage":{...}}

import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/demo/period"
import { buildDashboardData } from "@/lib/demo/payload-dashboard"
import { buildFunnelAnalysis } from "@/lib/demo/payload-funnel"

export const runtime = "nodejs"

const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

function responder(pergunta: string) {
  const now = new Date()
  const period = resolvePeriod("month", now.getFullYear(), now.getMonth() + 1)
  const d = buildDashboardData(period)
  const k = d.kpis
  const q = pergunta.toLowerCase()

  if (/funil|convers|score|qualifica/.test(q)) {
    const f = buildFunnelAnalysis(period)
    const linhas = f.score_by_stage.conversion_by_score
      .map((r) => `- **Score ${r.score}** — ${r.leads} leads, ${r.vendas} vendas (${r.taxa_venda}% de conversão)`)
      .join("\n")
    return {
      tools: ["consultar_funil", "conversao_por_score"],
      texto:
        `No período, o funil converteu **${k.taxa_conversao}%** dos agendamentos em venda.\n\n` +
        `Quebra por score de lead:\n\n${linhas}\n\n` +
        `A leitura relevante: a faixa **A** converte muito acima das demais, e a **D** ` +
        `praticamente não converte. Concentrar o esforço de abordagem em A e B tende a ` +
        `render mais que aumentar o volume bruto de leads.`,
    }
  }

  if (/closer|equipe|time|ranking|vendedor/.test(q)) {
    const linhas = d.closers
      .map((c, i) => `${i + 1}. **${c.name}** — ${c.vendas} vendas · ${brl(c.faturamento)} (${c.conversao}% de conversão)`)
      .join("\n")
    return {
      tools: ["ranking_closers"],
      texto: `Ranking de closers no período:\n\n${linhas}\n\nO time fechou **${k.volume_vendas} vendas**, com ticket médio de **${brl(k.ticket_medio)}**.`,
    }
  }

  if (/sdr|agendamento|lead/.test(q)) {
    const linhas = d.sdrs
      .slice(0, 5)
      .map((s) => `- **${s.name}** — ${s.agendamentos} agendamentos (${s.pct_meta_agend}% da meta) · ${s.leads} leads`)
      .join("\n")
    return {
      tools: ["ranking_sdrs", "consultar_metas"],
      texto: `Topo de funil no período: **${k.total_leads} leads**, **${k.total_mql} MQLs** e **${k.total_agendamentos} agendamentos**.\n\n${linhas}\n\nA taxa de agendamento sobre MQL está em **${k.taxa_agendamento}%**.`,
    }
  }

  if (/meta|ritmo|proje|forecast|fechar/.test(q)) {
    const falta = Math.max(d.metas.faturamento - k.faturamento, 0)
    return {
      tools: ["consultar_metas", "projetar_fechamento"],
      texto:
        `O faturamento está em **${brl(k.faturamento)}**, ou **${d.metas.pct_faturamento}%** da meta de ${brl(d.metas.faturamento)}.\n\n` +
        `- Ritmo atual: **${d.pace_status.replace("_", " ")}** (índice ${d.pace_ratio})\n` +
        `- Projeção de fechamento: **${brl(d.forecast.faturamento)}**\n` +
        `- Faltam **${brl(falta)}** em **${d.meta_diaria.dias_restantes} dias úteis** — ` +
        `cerca de **${brl(d.meta_diaria.faturamento)}/dia**.`,
    }
  }

  return {
    tools: ["consultar_kpis"],
    texto:
      `Resumo do período (**${d.period_label}**):\n\n` +
      `- Faturamento: **${brl(k.faturamento)}** (${d.metas.pct_faturamento}% da meta)\n` +
      `- Vendas: **${k.volume_vendas}** · ticket médio **${brl(k.ticket_medio)}**\n` +
      `- Leads: **${k.total_leads}** → MQLs: **${k.total_mql}** → Agendamentos: **${k.total_agendamentos}**\n` +
      `- Conversão agendamento → venda: **${k.taxa_conversao}%**\n\n` +
      `Pergunte sobre *funil*, *closers*, *SDRs* ou *meta* para eu abrir cada bloco.`,
  }
}

export async function POST(req: Request) {
  const user = await getAuthUser()
  if (!user) {
    return new Response(JSON.stringify({ error: "Não autenticado" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })
  }

  const body = (await req.json().catch(() => ({}))) as {
    message?: string
    conversation_id?: string
  }
  const pergunta = body.message ?? ""
  const { tools, texto } = responder(pergunta)

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

      send({ type: "conversation", conversation_id: body.conversation_id ?? `demo-${Date.now()}` })

      // Reproduz o ritmo da versão real: tools primeiro, depois o texto.
      await wait(280)
      send({ type: "tools_start", names: tools })
      await wait(520)
      const results = tools.map((name) => ({
        name,
        input: { periodo: "mtd" },
        output: "dataset sintético (demo)",
      }))
      send({ type: "tools_done", results })

      // Streama o texto em pedaços, como tokens.
      const partes = texto.match(/[\s\S]{1,18}/g) ?? [texto]
      for (const delta of partes) {
        send({ type: "text", delta })
        await wait(16)
      }

      send({
        type: "done",
        tool_calls: results,
        usage: { input_tokens: 0, output_tokens: 0, model: "demo (sem chamada de API)" },
      })
      controller.close()
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  })
}
