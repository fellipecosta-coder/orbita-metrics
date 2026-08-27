// GET /api/produto/alertas
// Sistema de alertas operacionais da Hub-trilha.
// Fonte: alerts (sem_faturamento, sem_acompanhamento, renovacao_*, inadimplencia, …).
//
// Retorna:
// - KPIs: total abertos, alta severidade, idade média
// - Por tipo (com média de idade)
// - Por guardiã (carga operacional)
// - Top trilhas com múltiplos alertas (foco prioritário)
// - Lista paginada com nomes resolvidos

import { NextResponse } from "next/server"
import { hubTrilhaClient, fetchAll } from "@/lib/produto/clients"
import { getAuthUser } from "@/lib/auth/server"
import { ESTAGIOS_ATIVOS, type Profile } from "@/lib/produto/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MS_DAY = 24 * 60 * 60 * 1000

interface Alert {
  id: string
  mentee_id: string | null
  cs_id: string | null
  type: string
  severity: string
  triggered_at: string
  resolved_at: string | null
  notes: string | null
}

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const url = new URL(req.url)
  const onlyType = url.searchParams.get("type") || null
  const onlySev = url.searchParams.get("severity") || null
  const guardiaFilter = url.searchParams.get("guardia") || null
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500)

  try {
    const supabase = hubTrilhaClient()

    const [alerts, profiles] = await Promise.all([
      fetchAll<Alert>(
        supabase,
        "alerts",
        "id,mentee_id,cs_id,type,severity,triggered_at,resolved_at,notes",
        (q) => q.is("resolved_at", null).order("triggered_at", { ascending: false }),
        20000,
      ),
      fetchAll<Profile>(
        supabase,
        "profiles",
        "id,name,produto,oferta,estagio,guardia_cs_id,data_vencimento",
      ),
    ])

    // Lookup helpers
    const profileById = new Map<string, Profile>()
    for (const p of profiles) profileById.set(p.id, p)
    const nomeById = new Map<string, string | null>()
    for (const p of profiles) nomeById.set(p.id, p.name)

    // Filtra alertas só de trilhas ATIVAS — pra não poluir com churned
    const ativasIds = new Set(
      profiles
        .filter((p) => p.estagio !== null && ESTAGIOS_ATIVOS.has(p.estagio))
        .map((p) => p.id),
    )
    let filtered = alerts.filter(
      (a) => a.mentee_id !== null && ativasIds.has(a.mentee_id),
    )

    if (onlyType) filtered = filtered.filter((a) => a.type === onlyType)
    if (onlySev) filtered = filtered.filter((a) => a.severity === onlySev)
    if (guardiaFilter) filtered = filtered.filter((a) => a.cs_id === guardiaFilter)

    const now = Date.now()
    function ageDias(triggered: string): number {
      return Math.round((now - new Date(triggered).getTime()) / MS_DAY)
    }

    // KPIs
    const totalAbertos = filtered.length
    const porSeveridade = { alta: 0, media: 0, info: 0, baixa: 0 }
    let idadeTotal = 0
    let maisAntigo = 0
    let abertosMais30d = 0
    for (const a of filtered) {
      const sev = a.severity as keyof typeof porSeveridade
      if (sev in porSeveridade) porSeveridade[sev]++
      const age = ageDias(a.triggered_at)
      idadeTotal += age
      if (age > maisAntigo) maisAntigo = age
      if (age > 30) abertosMais30d++
    }
    const idadeMedia = totalAbertos > 0 ? idadeTotal / totalAbertos : 0

    // Por tipo
    interface TypeAgg {
      type: string
      qtd: number
      idade_media: number
      severidade_topo: string
    }
    const typeMap = new Map<string, { qtd: number; idade_sum: number; sevs: Map<string, number> }>()
    for (const a of filtered) {
      const cur = typeMap.get(a.type) ?? { qtd: 0, idade_sum: 0, sevs: new Map() }
      cur.qtd++
      cur.idade_sum += ageDias(a.triggered_at)
      cur.sevs.set(a.severity, (cur.sevs.get(a.severity) ?? 0) + 1)
      typeMap.set(a.type, cur)
    }
    const porTipo: TypeAgg[] = Array.from(typeMap.entries())
      .map(([type, v]) => {
        const topSev =
          Array.from(v.sevs.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "info"
        return {
          type,
          qtd: v.qtd,
          idade_media: Number((v.idade_sum / v.qtd).toFixed(1)),
          severidade_topo: topSev,
        }
      })
      .sort((a, b) => b.qtd - a.qtd)

    // Por guardiã — carga
    interface GuardiaAgg {
      cs_id: string
      nome: string | null
      total: number
      por_severidade: { alta: number; media: number; info: number }
      por_tipo: Record<string, number>
    }
    const csMap = new Map<string, GuardiaAgg>()
    for (const a of filtered) {
      if (!a.cs_id) continue
      let g = csMap.get(a.cs_id)
      if (!g) {
        g = {
          cs_id: a.cs_id,
          nome: nomeById.get(a.cs_id) ?? null,
          total: 0,
          por_severidade: { alta: 0, media: 0, info: 0 },
          por_tipo: {},
        }
        csMap.set(a.cs_id, g)
      }
      g.total++
      if (a.severity === "alta") g.por_severidade.alta++
      else if (a.severity === "media") g.por_severidade.media++
      else if (a.severity === "info") g.por_severidade.info++
      g.por_tipo[a.type] = (g.por_tipo[a.type] ?? 0) + 1
    }
    const porGuardia = Array.from(csMap.values()).sort((a, b) => b.total - a.total)

    // Top trilhas com múltiplos alertas
    interface MenteeAgg {
      mentee_id: string
      nome: string | null
      produto: string | null
      guardia_cs_id: string | null
      guardia_nome: string | null
      data_vencimento: string | null
      qtd_alertas: number
      tipos: string[]
      tem_alta: boolean
    }
    const menteeMap = new Map<string, MenteeAgg>()
    for (const a of filtered) {
      if (!a.mentee_id) continue
      const p = profileById.get(a.mentee_id)
      let m = menteeMap.get(a.mentee_id)
      if (!m) {
        m = {
          mentee_id: a.mentee_id,
          nome: p?.name ?? null,
          produto: p?.produto ?? null,
          guardia_cs_id: p?.guardia_cs_id ?? null,
          guardia_nome: p?.guardia_cs_id ? nomeById.get(p.guardia_cs_id) ?? null : null,
          data_vencimento: p?.data_vencimento ?? null,
          qtd_alertas: 0,
          tipos: [],
          tem_alta: false,
        }
        menteeMap.set(a.mentee_id, m)
      }
      m.qtd_alertas++
      if (!m.tipos.includes(a.type)) m.tipos.push(a.type)
      if (a.severity === "alta") m.tem_alta = true
    }
    const trilhasPrioritarias = Array.from(menteeMap.values())
      .filter((m) => m.qtd_alertas >= 2)
      .sort((a, b) => b.qtd_alertas - a.qtd_alertas)
      .slice(0, 50)

    // Lista paginada — top N por alta severidade + idade
    const listaPriorizada = [...filtered]
      .sort((a, b) => {
        // alta > media > info; depois mais antigo primeiro
        const sevOrder: Record<string, number> = { alta: 0, media: 1, info: 2, baixa: 3 }
        const so = (sevOrder[a.severity] ?? 99) - (sevOrder[b.severity] ?? 99)
        if (so !== 0) return so
        return new Date(a.triggered_at).getTime() - new Date(b.triggered_at).getTime()
      })
      .slice(0, limit)
      .map((a) => {
        const p = a.mentee_id ? profileById.get(a.mentee_id) : null
        return {
          id: a.id,
          mentee_id: a.mentee_id,
          mentee_nome: p?.name ?? null,
          mentee_produto: p?.produto ?? null,
          mentee_data_vencimento: p?.data_vencimento ?? null,
          cs_id: a.cs_id,
          cs_nome: a.cs_id ? nomeById.get(a.cs_id) ?? null : null,
          type: a.type,
          severity: a.severity,
          triggered_at: a.triggered_at,
          idade_dias: ageDias(a.triggered_at),
          notes: a.notes,
        }
      })

    return NextResponse.json({
      kpis: {
        total_abertos: totalAbertos,
        por_severidade: porSeveridade,
        idade_media_dias: Number(idadeMedia.toFixed(1)),
        mais_antigo_dias: maisAntigo,
        abertos_mais_30d: abertosMais30d,
        tipos_distintos: porTipo.length,
        cs_envolvidas: porGuardia.length,
        trilhas_afetadas: menteeMap.size,
      },
      por_tipo: porTipo,
      por_guardia: porGuardia,
      trilhas_prioritarias: trilhasPrioritarias,
      lista: listaPriorizada,
      filtros: { type: onlyType, severity: onlySev, guardia: guardiaFilter },
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
