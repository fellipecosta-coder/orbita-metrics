// GET /api/produto/csat
// CSAT — Onboarding e Acompanhamento (= "NPS pós call" na árvore).
// Fonte: Órbita Forms (forms 'csat-onboarding' + 'csat-acompanhamento').
// Cálculo: média das 4 notas 1-5 por resposta, depois média global no período.

import { NextResponse } from "next/server"
import { orbitaFormsClient, fetchAll, FORM_IDS } from "@/lib/produto/clients"
import { getAuthUser } from "@/lib/auth/server"
import { resolvePeriod } from "@/lib/metrics/periods"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface RawResponse {
  id: string
  form_id: string
  data: Record<string, unknown>
  created_at: string
}

const FIELDS = {
  acompanhamento: [
    "nota_conducao_reuniao",
    "nota_compromisso_aplicar",
    "nota_utilidade_orientacoes",
    "nota_acompanhamento_suporte",
  ],
  onboarding: [
    "nota_clareza_papel",
    "nota_conducao_guardia",
    "nota_recepcao_guardias",
    "nota_recursos_mentoria",
  ],
} as const

function avg4(data: Record<string, unknown>, fields: readonly string[]): number | null {
  const vals: number[] = []
  for (const f of fields) {
    const v = Number(data[f])
    if (Number.isFinite(v) && v > 0) vals.push(v)
  }
  if (vals.length === 0) return null
  return vals.reduce((a, b) => a + b, 0) / vals.length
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
      (q) => q.in("form_id", [FORM_IDS.csat_acompanhamento, FORM_IDS.csat_onboarding]),
      5000,
    )

    const startMs = new Date(period.start + "T00:00:00Z").getTime()
    const endMsExclusive = new Date(period.end + "T23:59:59Z").getTime() + 1000

    function aggregate(formId: string, fields: readonly string[]) {
      const list = responses.filter((r) => r.form_id === formId)
      const inPeriod = list.filter((r) => {
        const t = new Date(r.created_at).getTime()
        return t >= startMs && t < endMsExclusive
      })

      function summarize(items: RawResponse[]) {
        const scores: number[] = []
        // Acumulador por campo pra ver onde está o ponto fraco
        const porCampo: Record<string, { sum: number; n: number }> = {}
        for (const f of fields) porCampo[f] = { sum: 0, n: 0 }

        for (const r of items) {
          const m = avg4(r.data || {}, fields)
          if (m !== null) scores.push(m)
          for (const f of fields) {
            const v = Number((r.data || {})[f])
            if (Number.isFinite(v) && v > 0) {
              porCampo[f].sum += v
              porCampo[f].n += 1
            }
          }
        }

        const media =
          scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0
        return {
          total_respostas: items.length,
          respostas_validas: scores.length,
          media: Number(media.toFixed(2)),
          // Escala 1-5 → percentual de "satisfeitas" (≥4)
          pct_satisfeitas: scores.length > 0
            ? Number(((scores.filter((s) => s >= 4).length / scores.length) * 100).toFixed(1))
            : 0,
          pct_insatisfeitas: scores.length > 0
            ? Number(((scores.filter((s) => s <= 2).length / scores.length) * 100).toFixed(1))
            : 0,
          por_campo: Object.entries(porCampo)
            .map(([campo, v]) => ({
              campo,
              media: v.n > 0 ? Number((v.sum / v.n).toFixed(2)) : 0,
              n: v.n,
            }))
            .sort((a, b) => a.media - b.media), // pior primeiro
        }
      }

      return {
        periodo: summarize(inPeriod),
        alltime: summarize(list),
      }
    }

    const acompanhamento = aggregate(FORM_IDS.csat_acompanhamento, FIELDS.acompanhamento)
    const onboarding = aggregate(FORM_IDS.csat_onboarding, FIELDS.onboarding)

    // Comentários (campo `comentario_aberto`)
    function comentariosFrom(formId: string) {
      return responses
        .filter((r) => r.form_id === formId)
        .filter((r) => {
          const t = new Date(r.created_at).getTime()
          return t >= startMs && t < endMsExclusive
        })
        .map((r) => {
          const d = r.data || {}
          const txt = (d["comentario_aberto"] as string) || null
          return {
            submitted_at: r.created_at,
            trilha_id: (d["trilha_id"] as string) ?? null,
            nome: (d["nome"] as string) ?? null,
            produto: (d["produto"] as string) ?? null,
            texto: txt,
            media: avg4(
              d,
              formId === FORM_IDS.csat_acompanhamento ? FIELDS.acompanhamento : FIELDS.onboarding,
            ),
          }
        })
        .filter((c) => c.texto !== null)
        .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
        .slice(0, 20)
    }

    return NextResponse.json({
      period,
      acompanhamento,
      onboarding,
      comentarios: {
        acompanhamento: comentariosFrom(FORM_IDS.csat_acompanhamento),
        onboarding: comentariosFrom(FORM_IDS.csat_onboarding),
      },
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
