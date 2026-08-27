// GET /api/produto/checkup
// Check-up Mensal (Órbita Forms `checkup-mensal`, n=207).
// Goldmine: NPS + funil mensal autodeclarado + financeiro + qualitativo.

import { NextResponse } from "next/server"
import { orbitaFormsClient, fetchAll, FORM_IDS } from "@/lib/produto/clients"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/metrics/periods"
import { parseBRL } from "@/lib/produto/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface RawResponse {
  id: string
  form_id: string
  data: Record<string, unknown>
  created_at: string
}

function num(v: unknown): number | null {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// Trilhas às vezes preenchem o campo de qtd com valor de faturamento.
// Cap conservador pra não envenenar a taxa de conversão.
function numCap(v: unknown, cap: number): number | null {
  const n = num(v)
  if (n === null) return null
  return n > cap ? null : n
}

function sum(arr: (number | null)[]): number {
  return arr.reduce<number>((s, n) => s + (n ?? 0), 0)
}

function avg(arr: (number | null)[]): number {
  const valid = arr.filter((n): n is number => n !== null && Number.isFinite(n))
  if (valid.length === 0) return 0
  return valid.reduce((s, n) => s + n, 0) / valid.length
}

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const periodo = (url.searchParams.get("periodo") ?? "mtd") as
    | "mtd" | "this_month" | "last_30_days" | "this_quarter" | "ytd"

  try {
    const period = resolvePeriod(periodo)
    const supabase = orbitaFormsClient()

    const responses = await fetchAll<RawResponse>(
      supabase,
      "responses",
      "id,form_id,data,created_at",
      (q) => q.eq("form_id", FORM_IDS.checkup_mensal),
      5000,
    )

    const startMs = new Date(period.start + "T00:00:00Z").getTime()
    const endMsExclusive = new Date(period.end + "T23:59:59Z").getTime() + 1000

    const inPeriod = responses.filter((r) => {
      const t = new Date(r.created_at).getTime()
      return t >= startMs && t < endMsExclusive
    })

    // Agrega funil + financeiro autodeclarado (campos reais do form, prefixo novos_/recorrentes_)
    const npsScores: (number | null)[] = []
    const novosLeads: (number | null)[] = []
    const novosAgendaram: (number | null)[] = []
    const novosCompareceram: (number | null)[] = []
    const novosVendas: (number | null)[] = []
    const novosTicket: (number | null)[] = []
    const novosFat: (number | null)[] = []
    const recorrentesLeads: (number | null)[] = []
    const recorrentesVendas: (number | null)[] = []
    const recorrentesFat: (number | null)[] = []
    const metaFat: (number | null)[] = []
    const investTrafego: (number | null)[] = []
    const precoAgendamento: (number | null)[] = []

    type Classif = "promotora" | "passiva" | "detratora"
    const classifCount: Record<Classif, number> = { promotora: 0, passiva: 0, detratora: 0 }
    interface QualItem {
      response_id: string
      submitted_at: string
      trilha_id: string | null
      score: number | null
      maior_desafio: string | null
      percepcao_progresso: string | null
      feedback_recursos: string | null
      gratidao: string | null
    }
    const qualitativos: QualItem[] = []

    for (const r of inPeriod) {
      const d = r.data || {}
      const score = num(d["nps_score"])
      npsScores.push(score)
      if (score !== null) {
        if (score >= 9) classifCount.promotora++
        else if (score >= 7) classifCount.passiva++
        else classifCount.detratora++
      }

      novosLeads.push(numCap(d["novos_leads"], 10000))
      novosAgendaram.push(numCap(d["novos_agendaram"], 10000))
      novosCompareceram.push(numCap(d["novos_compareceram"], 5000))
      novosVendas.push(numCap(d["novos_vendas"], 200))
      novosTicket.push(parseBRL(d["novos_ticket_medio"]))
      novosFat.push(parseBRL(d["novos_faturamento"]))
      recorrentesLeads.push(numCap(d["recorrentes_leads"], 10000))
      recorrentesVendas.push(numCap(d["recorrentes_vendas"], 200))
      recorrentesFat.push(parseBRL(d["recorrentes_faturamento"]))
      metaFat.push(parseBRL(d["meta_faturamento_mes"]))
      investTrafego.push(parseBRL(d["investimento_trafego"]))
      precoAgendamento.push(parseBRL(d["preco_agendamento"]))

      qualitativos.push({
        response_id: r.id,
        submitted_at: r.created_at,
        trilha_id: (d["trilha_id"] as string) ?? null,
        score,
        maior_desafio: (d["maior_desafio"] as string) ?? null,
        percepcao_progresso: (d["percepcao_progresso"] as string) ?? null,
        feedback_recursos: (d["feedback_recursos"] as string) ?? null,
        gratidao: (d["gratidao"] as string) ?? null,
      })
    }

    const total = inPeriod.length
    const npsScore =
      total > 0
        ? Number(
            (
              (classifCount.promotora / total) * 100 -
              (classifCount.detratora / total) * 100
            ).toFixed(1),
          )
        : 0

    // Distribuição mensal (mes_referencia → contagem)
    const porMes = new Map<string, number>()
    for (const r of inPeriod) {
      const mes = (r.data?.["mes_referencia"] as string) || r.created_at.slice(0, 7)
      porMes.set(mes, (porMes.get(mes) ?? 0) + 1)
    }

    return NextResponse.json({
      period,
      total_respostas: total,
      total_alltime: responses.length,
      nps: {
        score: npsScore,
        promotoras: classifCount.promotora,
        passivas: classifCount.passiva,
        detratoras: classifCount.detratora,
        nota_media: Number(avg(npsScores).toFixed(1)),
      },
      funil_novos: {
        total_leads: sum(novosLeads),
        total_agendaram: sum(novosAgendaram),
        total_compareceram: sum(novosCompareceram),
        total_vendas: sum(novosVendas),
        ticket_medio: Number(avg(novosTicket).toFixed(2)),
        taxa_lead_to_agend:
          sum(novosLeads) > 0
            ? Number(((sum(novosAgendaram) / sum(novosLeads)) * 100).toFixed(1))
            : 0,
        taxa_agend_to_comp:
          sum(novosAgendaram) > 0
            ? Number(((sum(novosCompareceram) / sum(novosAgendaram)) * 100).toFixed(1))
            : 0,
        taxa_comp_to_venda:
          sum(novosCompareceram) > 0
            ? Number(((sum(novosVendas) / sum(novosCompareceram)) * 100).toFixed(1))
            : 0,
      },
      recorrentes: {
        total_leads: sum(recorrentesLeads),
        total_vendas: sum(recorrentesVendas),
        faturamento: sum(recorrentesFat),
      },
      financeiro_agregado: {
        faturamento_novos: sum(novosFat),
        faturamento_recorrentes: sum(recorrentesFat),
        faturamento_total: sum(novosFat) + sum(recorrentesFat),
        meta_total: sum(metaFat),
        atingimento_pct:
          sum(metaFat) > 0
            ? Number((((sum(novosFat) + sum(recorrentesFat)) / sum(metaFat)) * 100).toFixed(1))
            : 0,
        investimento_trafego_total: sum(investTrafego),
        cac:
          sum(novosVendas) > 0
            ? Number((sum(investTrafego) / sum(novosVendas)).toFixed(2))
            : 0,
        preco_agendamento_medio: Number(avg(precoAgendamento).toFixed(2)),
      },
      respostas_por_mes: Array.from(porMes.entries())
        .map(([mes, qtd]) => ({ mes, qtd }))
        .sort((a, b) => a.mes.localeCompare(b.mes)),
      qualitativos_recentes: qualitativos
        .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
        .slice(0, 20),
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
