// GET /api/produto/engajamento
// Engajamento da carteira CS: calls (acompanhamento), saúde por dimensão,
// % com call recente, plataforma (proxy via health_scores.breakdown).

import { NextResponse } from "next/server"
import { hubTrilhaClient, fetchAll } from "@/lib/produto/clients"
import { getAuthUser } from "@/lib/auth/server"
import {
  ESTAGIOS_ATIVOS,
  type HealthScore,
  type Meeting,
  type Profile,
} from "@/lib/produto/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MS_DAY = 24 * 60 * 60 * 1000
const DIMENSOES = [
  "whats",
  "hotspot",
  "encontros",
  "financeiro",
  "plataforma",
  "area_membros",
] as const

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const guardiaFilter = url.searchParams.get("guardia") || null

  try {
    const supabase = hubTrilhaClient()

    const [profilesAll, healthAll, meetingsAll] = await Promise.all([
      fetchAll<Profile>(
        supabase,
        "profiles",
        "id,name,produto,oferta,estagio,guardia_cs_id,onboarding_step",
      ),
      fetchAll<HealthScore>(
        supabase,
        "health_scores",
        "mentee_id,score,breakdown,calculated_at",
        (q) => q.order("calculated_at", { ascending: false }),
        30000,
      ),
      fetchAll<Meeting>(
        supabase,
        "meetings",
        "mentee_id,cs_id,date,type,duration_minutes",
      ),
    ])

    const ativas = profilesAll.filter(
      (p) =>
        p.estagio !== null &&
        ESTAGIOS_ATIVOS.has(p.estagio) &&
        p.produto !== null &&
        (guardiaFilter ? p.guardia_cs_id === guardiaFilter : true),
    )
    const ativasIds = new Set(ativas.map((p) => p.id))
    const baseAtiva = ativas.length

    // Latest health por mentee
    const latestByMentee = new Map<string, HealthScore>()
    for (const h of healthAll) {
      if (!latestByMentee.has(h.mentee_id)) latestByMentee.set(h.mentee_id, h)
    }
    const latestAtivas = Array.from(latestByMentee.entries())
      .filter(([id]) => ativasIds.has(id))
      .map(([, h]) => h)

    // Score geral
    let scoreSum = 0
    const dist = { critico: 0, atencao: 0, medio: 0, saudavel: 0 }
    const dimSums: Record<string, { sum: number; n: number; zeros: number }> = {}
    for (const d of DIMENSOES) dimSums[d] = { sum: 0, n: 0, zeros: 0 }

    for (const h of latestAtivas) {
      const s = Number(h.score ?? 0)
      scoreSum += s
      if (s <= 30) dist.critico++
      else if (s <= 50) dist.atencao++
      else if (s <= 70) dist.medio++
      else dist.saudavel++

      const br = h.breakdown ?? {}
      for (const d of DIMENSOES) {
        const raw = (br as Record<string, unknown>)[d]
        if (raw === null || raw === undefined) continue
        const n =
          typeof raw === "object" && raw !== null
            ? Number((raw as Record<string, unknown>).score ?? (raw as Record<string, unknown>).value ?? 0)
            : Number(raw)
        if (Number.isFinite(n)) {
          dimSums[d].sum += n
          dimSums[d].n += 1
          if (n === 0) dimSums[d].zeros += 1
        }
      }
    }
    const scoreAvg = latestAtivas.length > 0 ? scoreSum / latestAtivas.length : 0

    const dimAvgs = DIMENSOES.map((d) => ({
      dimensao: d,
      media: dimSums[d].n > 0 ? Number((dimSums[d].sum / dimSums[d].n).toFixed(1)) : 0,
      n: dimSums[d].n,
      // Trilhas com 0 nessa dim — proxy de "nunca acessou plataforma/WhatsApp/etc"
      zeros: dimSums[d].zeros,
      pct_zeros: dimSums[d].n > 0 ? Number(((dimSums[d].zeros / dimSums[d].n) * 100).toFixed(1)) : 0,
    })).sort((a, b) => a.media - b.media)

    // Calls
    const acompanhamento = meetingsAll.filter(
      (m) => m.type === "acompanhamento" && ativasIds.has(m.mentee_id),
    )
    const onboardingMeetings = meetingsAll.filter(
      (m) => m.type === "onboarding" && ativasIds.has(m.mentee_id),
    )

    const now = Date.now()
    const ultimaCallPorMentee = new Map<string, string>()
    for (const m of acompanhamento) {
      const prev = ultimaCallPorMentee.get(m.mentee_id)
      if (!prev || m.date > prev) ultimaCallPorMentee.set(m.mentee_id, m.date)
    }
    let comCall30d = 0
    let comCall7d = 0
    let semCall = 0
    for (const id of ativasIds) {
      const ult = ultimaCallPorMentee.get(id)
      if (!ult) {
        semCall++
        continue
      }
      const diff = (now - new Date(ult).getTime()) / MS_DAY
      if (diff <= 7) comCall7d++
      if (diff <= 30) comCall30d++
    }

    // Trilhas em risco crítico (com profile data)
    const profileById = new Map<string, Profile>(ativas.map((p) => [p.id, p]))
    const emRiscoCritico = latestAtivas
      .filter((h) => (h.score ?? 0) <= 30)
      .map((h) => {
        const p = profileById.get(h.mentee_id)!
        const ult = ultimaCallPorMentee.get(h.mentee_id) ?? null
        return {
          mentee_id: h.mentee_id,
          nome: p.name,
          produto: p.produto,
          score: Number(h.score ?? 0),
          ultima_call: ult,
          dias_sem_call: ult
            ? Math.floor((now - new Date(ult).getTime()) / MS_DAY)
            : null,
          guardia_cs_id: p.guardia_cs_id,
        }
      })
      .sort((a, b) => a.score - b.score)
      .slice(0, 30)

    return NextResponse.json({
      base_ativa: baseAtiva,
      mentees_avaliadas: latestAtivas.length,
      score_medio: Number(scoreAvg.toFixed(1)),
      distribuicao_risco: dist,
      pct_em_risco:
        latestAtivas.length > 0
          ? Number((((dist.critico + dist.atencao) / latestAtivas.length) * 100).toFixed(1))
          : 0,
      dimensoes: dimAvgs,
      calls: {
        total_acompanhamento: acompanhamento.length,
        total_onboarding: onboardingMeetings.length,
        com_call_7d: comCall7d,
        com_call_30d: comCall30d,
        sem_call: semCall,
        pct_com_call_30d:
          baseAtiva > 0 ? Number(((comCall30d / baseAtiva) * 100).toFixed(1)) : 0,
        pct_sem_call:
          baseAtiva > 0 ? Number(((semCall / baseAtiva) * 100).toFixed(1)) : 0,
      },
      em_risco_critico: emRiscoCritico,
      filtro_guardia: guardiaFilter,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
