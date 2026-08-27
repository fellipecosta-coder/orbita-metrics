// GET /api/highlights — sidebar "Acontecimentos da Semana"
//
// Cruza:
//   - Eventos últimos 7 dias (eventos_negocio)
//   - Anomalias detectadas no briefing diário (daily_briefings.payload.anomalias)
//   - Próximos 7 dias (campanhas/feriados/sprints)
//   - Vitórias 24h (do briefing)
//
// Cada item tem `playbook_sugerido` quando aplicável (link pra contexto/business/playbooks/).

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { createClient } from "@supabase/supabase-js"
import { queryEvents } from "@/lib/events/query"
import { todayBRT } from "@/lib/metrics/periods"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface Highlight {
  kind:
    | "evento_passado"
    | "evento_futuro"
    | "anomalia"
    | "vitoria"
    | "ponto_atencao"
    | "venda_top"
    | "oportunidade"
    | "pauta_comercial"
    | "meta_diaria"
  scope: "geral" | "comercial"
  date: string
  title: string
  description?: string
  severity?: "alta" | "media" | "baixa"
  metric?: string
  playbook?: string
  action_suggestion?: string
  link?: string
  autor?: string
  tags?: string[]
  valor?: number
}

function _supa() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase config ausente")
  return createClient(url, key, { auth: { persistSession: false } })
}

const SEVERIDADE_TIPO: Record<string, "alta" | "media" | "baixa"> = {
  campanha: "media",
  meta_change: "alta",
  externo: "baixa",
  contratacao: "media",
  demissao: "alta",
  preco: "alta",
  produto: "alta",
  sistema: "baixa",
  reorg: "alta",
}

const PLAYBOOK_POR_METRICA: Record<string, string> = {
  taxa_no_show: "spike_no_show",
  taxa_conversao_agendamento_venda: "queda_conversao_sdr",
  receita_total: "desvio_receita_meta",
  receita_vendas_novas: "desvio_receita_meta",
  pipeline_aberto: "queda_pipeline",
}

const ACAO_POR_PLAYBOOK: Record<string, string> = {
  spike_no_show: "Revisar slots de horário e processo de confirmação 24h antes",
  queda_conversao_sdr: "Auditar últimos 10 agendamentos do SDR — mix MQL vs Neutro",
  desvio_receita_meta: "Decompor por tipo_venda + ver forecast — sprint final se necessário",
  queda_pipeline: "Verificar entrada de leads + zerar 'Novo Deal' do pipe",
}

function _formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("T")[0].split("-")
  return `${d}/${m}/${y.slice(2)}`
}

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const today = todayBRT()
  const sevenAgo = new Date(today + "T03:00:00Z")
  sevenAgo.setUTCDate(sevenAgo.getUTCDate() - 7)
  const sevenForward = new Date(today + "T03:00:00Z")
  sevenForward.setUTCDate(sevenForward.getUTCDate() + 7)

  const highlights: Highlight[] = []

  // === 1. Eventos passados (últimos 7d) ===
  try {
    const past = await queryEvents({
      start_date: sevenAgo.toISOString().slice(0, 10),
      end_date: today,
      limit: 10,
    })
    for (const e of past.events) {
      highlights.push({
        kind: "evento_passado",
        scope: e.dominio === "vendas" ? "comercial" : "geral",
        date: e.data_inicio,
        title: e.titulo,
        description: e.descricao ?? undefined,
        severity: SEVERIDADE_TIPO[e.tipo] ?? "baixa",
      })
    }
  } catch {
    /* silent */
  }

  // === 2. Eventos futuros (próximos 7d) ===
  try {
    const future = await queryEvents({
      start_date: today,
      end_date: sevenForward.toISOString().slice(0, 10),
      limit: 10,
    })
    for (const e of future.events) {
      // Evita duplicar com passados (mesmo evento)
      if (highlights.some((h) => h.kind === "evento_passado" && h.title === e.titulo)) continue
      highlights.push({
        kind: "evento_futuro",
        scope: e.dominio === "vendas" ? "comercial" : "geral",
        date: e.data_inicio,
        title: e.titulo,
        description: e.descricao ?? undefined,
        severity: SEVERIDADE_TIPO[e.tipo] ?? "baixa",
      })
    }
  } catch {
    /* silent */
  }

  // === 3. Anomalias + vitórias do briefing mais recente ===
  try {
    const { data } = await _supa()
      .from("daily_briefings")
      .select("data, payload, status")
      .order("data", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (data?.payload) {
      const p = data.payload as Record<string, unknown>
      const anomalias = (p.anomalias as Array<Record<string, unknown>>) ?? []
      for (const a of anomalias) {
        const metric = a.metrica as string | undefined
        const playbook = metric ? PLAYBOOK_POR_METRICA[metric] : undefined
        const valor = Number(a.valor ?? 0)
        const baseline = Number(a.baseline_30d ?? 0)
        const deltaPct = a.delta_pct as number | undefined
        highlights.push({
          kind: "anomalia",
          scope: metric && metric.startsWith("receita") ? "comercial" : "geral",
          date: (data.data as string) ?? today,
          title: `${metric ?? "métrica"}: ${valor.toLocaleString("pt-BR")} (baseline ${baseline.toLocaleString("pt-BR")})`,
          description:
            deltaPct != null
              ? `Variação de ${(deltaPct * 100).toFixed(1)}% vs baseline 30d.`
              : undefined,
          severity: (a.severidade as Highlight["severity"]) ?? "media",
          metric,
          playbook,
          action_suggestion: playbook ? ACAO_POR_PLAYBOOK[playbook] : undefined,
          link: playbook
            ? `/contexto/business/playbooks/${playbook}.md`
            : undefined,
        })
      }

      const vitorias = (p.vitorias_24h as Array<Record<string, unknown>>) ?? []
      for (const v of vitorias) {
        highlights.push({
          kind: "vitoria",
          scope: "comercial",
          date: (data.data as string) ?? today,
          title: (v.descricao as string) ?? "Vitória",
        })
      }
    }
  } catch {
    /* silent */
  }

  // === 4. Vendas top + oportunidades (vendas_recentes) ===
  try {
    const { data: vendas } = await _supa()
      .from("vendas_recentes")
      .select("data_venda, nome_lead, closer, sdr, produto, montante, receita, categoria")
      .gte("data_venda", sevenAgo.toISOString().slice(0, 10))
      .order("montante", { ascending: false })
      .limit(5)
    for (const v of vendas ?? []) {
      const montante = Number(v.montante ?? 0)
      const receita = Number(v.receita ?? 0)
      highlights.push({
        kind: "venda_top",
        scope: "comercial",
        date: v.data_venda as string,
        title: `${v.nome_lead} — ${v.produto ?? "?"} · R$ ${montante.toLocaleString("pt-BR")}`,
        description: `Closer: ${v.closer ?? "?"}${v.sdr ? ` · SDR: ${v.sdr}` : ""} · Categoria: ${v.categoria ?? "?"}`,
        severity: "baixa",
        valor: montante,
        action_suggestion:
          receita / montante < 0.3
            ? "Cash collected baixo — acompanhar recorrência"
            : undefined,
      })
    }
  } catch {
    /* silent */
  }

  // === 5. Pautas do #qg-vendas (últimas 14 dias) ===
  try {
    const start14 = new Date(today + "T03:00:00Z")
    start14.setUTCDate(start14.getUTCDate() - 14)
    const { data: pautas } = await _supa()
      .from("pautas_comerciais")
      .select("data, autor, texto_resumo, tags, importancia, metricas_mencionadas")
      .gte("data", start14.toISOString().slice(0, 10))
      .order("importancia", { ascending: false })
      .order("data", { ascending: false })
      .limit(5)
    for (const p of pautas ?? []) {
      const importancia = Number(p.importancia ?? 1)
      highlights.push({
        kind: "pauta_comercial",
        scope: "comercial",
        date: p.data as string,
        title: (p.texto_resumo as string) ?? "Pauta sem resumo",
        autor: p.autor as string | undefined,
        tags: (p.tags as string[]) ?? undefined,
        severity:
          importancia >= 4 ? "alta" : importancia >= 3 ? "media" : "baixa",
      })
    }
  } catch {
    /* silent */
  }

  // Ordena: anomalia > venda_top > pauta_comercial > vitoria > ponto_atencao > evento_passado > evento_futuro
  const severityScore: Record<string, number> = {
    anomalia: 100,
    venda_top: 80,
    pauta_comercial: 60,
    vitoria: 55,
    oportunidade: 50,
    ponto_atencao: 40,
    meta_diaria: 35,
    evento_passado: 20,
    evento_futuro: 10,
  }
  const sevPriority: Record<string, number> = { alta: 3, media: 2, baixa: 1 }
  highlights.sort(
    (a, b) =>
      (severityScore[b.kind] ?? 0) +
      (sevPriority[b.severity ?? "baixa"] ?? 0) -
      ((severityScore[a.kind] ?? 0) + (sevPriority[a.severity ?? "baixa"] ?? 0))
  )

  // Split por scope pra o front renderizar tabs
  const comercial = highlights.filter((h) => h.scope === "comercial").slice(0, 20)
  const geral = highlights.filter((h) => h.scope === "geral").slice(0, 20)

  return NextResponse.json({
    week_start: sevenAgo.toISOString().slice(0, 10),
    week_end: sevenForward.toISOString().slice(0, 10),
    highlights: highlights.slice(0, 30),
    comercial,
    geral,
    counts: { total: highlights.length, comercial: comercial.length, geral: geral.length },
  })
}
