// GET /api/produto/guardias
// Performance das guardiãs (CS managers) — ranking composto + benchmarking.
//
// Eixos (cada um normalizado 0-100):
//   saúde       (25%) — health_score médio da carteira da guardiã
//   engajamento (20%) — % trilhas com call últimos 30d
//   satisfação  (25%) — NPS+CSAT médio (ponderado pelo n)
//   retenção    (20%) — taxa de renovação completa + 1/(churn+1)
//   evolução    (10%) — % atingimento de meta médio (checkup-mensal)
//
// Cruzamentos:
//   profiles.guardia_cs_id → carteira ativa
//   meetings.cs_id         → frequência de calls
//   renewals.cs_id         → renovações
//   csat.data.cs_id        → satisfação pós-call
//   checkup.data.trilha_id → profile → guardia (evolução autodeclarada)

import { NextResponse } from "next/server"
import { hubTrilhaClient, orbitaFormsClient, fetchAll, FORM_IDS } from "@/lib/produto/clients"
import { getAuthUser } from "@/lib/auth/server"
import {
  ESTAGIOS_ATIVOS,
  ESTAGIO_CHURN,
  parseBRL,
  type HealthScore,
  type Meeting,
  type Profile,
  type Renewal,
} from "@/lib/produto/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MS_DAY = 24 * 60 * 60 * 1000

interface FormResponse {
  id: string
  form_id: string
  data: Record<string, unknown>
  created_at: string
}

const CSAT_ACOMP_FIELDS = [
  "nota_conducao_reuniao",
  "nota_compromisso_aplicar",
  "nota_utilidade_orientacoes",
  "nota_acompanhamento_suporte",
]
const CSAT_ONB_FIELDS = [
  "nota_clareza_papel",
  "nota_conducao_guardia",
  "nota_recepcao_guardias",
  "nota_recursos_mentoria",
]

function avg4(d: Record<string, unknown>, fields: string[]): number | null {
  const vals: number[] = []
  for (const f of fields) {
    const v = Number(d[f])
    if (Number.isFinite(v) && v > 0) vals.push(v)
  }
  return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null
}
function num(v: unknown): number | null {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x))
}

interface GuardiaAgg {
  cs_id: string
  nome: string | null
  // Carteira
  carteira_total: number
  carteira_acomp: number
  carteira_onb: number
  carteira_em_renov: number
  carteira_pausada: number
  churn_total: number
  // Por produto
  auroras: number
  mentorias: number
  // Tier (cs_assignments) — distribuição na carteira ATIVA
  tier_entrada: number
  tier_mediano: number
  tier_top: number
  // Saúde
  scores: number[]
  // Engajamento (calls)
  com_call_7d: number
  com_call_30d: number
  sem_call: number
  ultimas_calls: { mentee_id: string; date: string }[]
  // Streaks (consistência de cadastro de revenue)
  streak_atuais: number[]
  // Satisfação (Órbita Forms)
  csat_acomp_medias: number[]
  csat_onb_medias: number[]
  nps_scores: number[]
  nps_check_scores: number[]
  // Retenção
  renov_total: number
  renov_completa: number
  renov_cancelada: number
  ascensoes: number
  // Evolução real — revenue_records das trilhas da carteira
  // atingimentos_mensais: lista de %atingimento dos últimos 3 meses fechados
  atingimentos: number[]
  // crescimento_pct: % crescimento médio (rev últ. 3 meses vs 3 anteriores)
  crescimentos: number[]
  // ativas com pelo menos 1 cadastro nos últimos 60d
  com_cadastro_60d: number
  // Alertas operacionais
  alertas_abertos: number
  alertas_alta: number
  // Inadimplentes na carteira
  inadimplentes: number
}

function emptyAgg(cs_id: string, nome: string | null): GuardiaAgg {
  return {
    cs_id,
    nome,
    carteira_total: 0,
    carteira_acomp: 0,
    carteira_onb: 0,
    carteira_em_renov: 0,
    carteira_pausada: 0,
    churn_total: 0,
    auroras: 0,
    mentorias: 0,
    tier_entrada: 0,
    tier_mediano: 0,
    tier_top: 0,
    scores: [],
    com_call_7d: 0,
    com_call_30d: 0,
    sem_call: 0,
    ultimas_calls: [],
    streak_atuais: [],
    csat_acomp_medias: [],
    csat_onb_medias: [],
    nps_scores: [],
    nps_check_scores: [],
    renov_total: 0,
    renov_completa: 0,
    renov_cancelada: 0,
    ascensoes: 0,
    atingimentos: [],
    crescimentos: [],
    com_cadastro_60d: 0,
    alertas_abertos: 0,
    alertas_alta: 0,
    inadimplentes: 0,
  }
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0
  const s = [...arr].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid]
}

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  try {
    const hub = hubTrilhaClient()
    const forms = orbitaFormsClient()

    // ─── 1. Fetches paralelos ────────────────────────────────────────────
    interface RevRecord {
      user_id: string
      month: number
      year: number
      total_revenue: number
      next_month_goal: number
    }
    interface AssignRow {
      cs_id: string
      mentee_id: string
      tier: string
      active: boolean
    }
    interface StreakRow {
      user_id: string
      current_streak: number
    }
    interface AlertRow {
      mentee_id: string | null
      cs_id: string | null
      type: string
      severity: string
      resolved_at: string | null
    }
    interface DimRow {
      mentee_id: string
      cs_id: string | null
      inadimplente: boolean
    }

    const [
      profiles,
      healthAll,
      meetingsAll,
      renewalsAll,
      formsResponses,
      revenueRecords,
      assignments,
      streaks,
      alerts,
      dimensions,
    ] = await Promise.all([
      fetchAll<Profile>(
        hub,
        "profiles",
        "id,name,produto,oferta,estagio,guardia_cs_id,data_compra,data_vencimento,numero_ciclo,avg_revenue",
      ),
      fetchAll<HealthScore>(
        hub,
        "health_scores",
        "mentee_id,score,breakdown,calculated_at",
        (q) => q.order("calculated_at", { ascending: false }),
        30000,
      ),
      fetchAll<Meeting>(hub, "meetings", "mentee_id,cs_id,date,type,duration_minutes"),
      fetchAll<Renewal>(
        hub,
        "renewals",
        "mentee_id,cs_id,status,tipo,data_renovacao",
      ),
      fetchAll<FormResponse>(
        forms,
        "responses",
        "id,form_id,data,created_at",
        (q) =>
          q.in("form_id", [
            FORM_IDS.nps,
            FORM_IDS.csat_acompanhamento,
            FORM_IDS.csat_onboarding,
            FORM_IDS.checkup_mensal,
          ]),
        5000,
      ),
      fetchAll<RevRecord>(
        hub,
        "revenue_records",
        "user_id,month,year,total_revenue,next_month_goal",
      ),
      fetchAll<AssignRow>(
        hub,
        "cs_assignments",
        "cs_id,mentee_id,tier,active",
        (q) => q.eq("active", true),
      ),
      fetchAll<StreakRow>(hub, "streaks", "user_id,current_streak"),
      fetchAll<AlertRow>(
        hub,
        "alerts",
        "mentee_id,cs_id,type,severity,resolved_at",
        (q) => q.is("resolved_at", null),
        20000,
      ),
      fetchAll<DimRow>(hub, "cs_mentee_dimensions", "mentee_id,cs_id,inadimplente"),
    ])

    // ─── 2. Latest health por mentee ─────────────────────────────────────
    const latestHealthByMentee = new Map<string, HealthScore>()
    for (const h of healthAll) {
      if (!latestHealthByMentee.has(h.mentee_id)) latestHealthByMentee.set(h.mentee_id, h)
    }

    // ─── 3. Última call por mentee ───────────────────────────────────────
    const ultimaCallPorMentee = new Map<string, string>()
    for (const m of meetingsAll) {
      if (m.type !== "acompanhamento") continue
      const cur = ultimaCallPorMentee.get(m.mentee_id)
      if (!cur || m.date > cur) ultimaCallPorMentee.set(m.mentee_id, m.date)
    }

    // ─── 4. Profile lookup pra resolver trilha → guardia ──────────────
    const profilesById = new Map<string, Profile>()
    for (const p of profiles) profilesById.set(p.id, p)

    // ─── 4b. Tier por mentee (cs_assignments active) ─────────────────────
    const tierByMentee = new Map<string, string>()
    for (const a of assignments) {
      if (a.active) tierByMentee.set(a.mentee_id, a.tier)
    }

    // ─── 4c. Streak por mentee ───────────────────────────────────────────
    const streakByMentee = new Map<string, number>()
    for (const s of streaks) streakByMentee.set(s.user_id, s.current_streak)

    // ─── 4d. Inadimplentes (cs_mentee_dimensions) ────────────────────────
    const inadimplentesByMentee = new Set<string>()
    for (const d of dimensions) {
      if (d.inadimplente) inadimplentesByMentee.add(d.mentee_id)
    }

    // ─── 4e. revenue_records: ordenar por user_id + tempo (asc) ──────────
    // Agrupa por user_id; só meses VÁLIDOS (não futuros)
    const nowMs = Date.now()
    const nowDate = new Date()
    const currentYM = nowDate.getUTCFullYear() * 100 + (nowDate.getUTCMonth() + 1)
    const revByUser = new Map<string, RevRecord[]>()
    for (const r of revenueRecords) {
      const ym = r.year * 100 + r.month
      if (ym > currentYM) continue // ignora datas futuras (erros de cadastro)
      if (r.year < 2024) continue // sanity
      const arr = revByUser.get(r.user_id) ?? []
      arr.push(r)
      revByUser.set(r.user_id, arr)
    }
    for (const arr of revByUser.values()) {
      arr.sort((a, b) => a.year * 100 + a.month - (b.year * 100 + b.month))
    }

    // Função: % atingimento do último mês fechado (current_month - 1)
    function atingimentoUltimoMes(userId: string): number | null {
      const arr = revByUser.get(userId)
      if (!arr || arr.length === 0) return null
      // Pega o registro do mês anterior ao atual (fechado)
      const last = arr[arr.length - 1]
      // Meta é o `next_month_goal` do registro ANTERIOR; ou usa o atual como fallback
      // Mais simples e útil: compara total_revenue com a meta DELE PRÓPRIO (next_month_goal foi a meta pro mês seguinte).
      // Como next_month_goal é a meta pro mês seguinte, pra checar atingimento DESTE mês, precisaríamos do registro anterior.
      // Simplificação defensável: se temos pelo menos 2 records, usar metaAnterior = arr[-2].next_month_goal vs arr[-1].total_revenue.
      if (arr.length >= 2) {
        const meta = Number(arr[arr.length - 2].next_month_goal || 0)
        const real = Number(last.total_revenue || 0)
        if (meta > 0) return (real / meta) * 100
      }
      // Fallback: comparar com a própria meta dele (mesmo período) — só se for o único disponível
      const metaSelf = Number(last.next_month_goal || 0)
      const real = Number(last.total_revenue || 0)
      if (metaSelf > 0 && real > 0) return (real / metaSelf) * 100
      return null
    }

    // Função: % crescimento (últ 3 meses vs 3 anteriores)
    function crescimentoUltimo(userId: string): number | null {
      const arr = revByUser.get(userId)
      if (!arr || arr.length < 4) return null
      const ultimos3 = arr.slice(-3)
      const anteriores3 = arr.slice(-6, -3)
      if (anteriores3.length === 0) return null
      const u = ultimos3.reduce((s, r) => s + Number(r.total_revenue || 0), 0) / ultimos3.length
      const a = anteriores3.reduce((s, r) => s + Number(r.total_revenue || 0), 0) / anteriores3.length
      if (a <= 0) return null
      return ((u - a) / a) * 100
    }

    // Função: cadastrou nos últimos 60d?
    function temCadastroRecente(userId: string): boolean {
      const arr = revByUser.get(userId)
      if (!arr || arr.length === 0) return false
      const last = arr[arr.length - 1]
      const lastYM = last.year * 100 + last.month
      // Cadastrado no mês atual ou anterior
      const target = currentYM
      const prevMonth = nowDate.getUTCMonth() === 0
        ? (nowDate.getUTCFullYear() - 1) * 100 + 12
        : nowDate.getUTCFullYear() * 100 + nowDate.getUTCMonth()
      return lastYM >= prevMonth && lastYM <= target
    }

    // ─── 5. Inicializa agregadores por guardia ───────────────────────────
    const aggs = new Map<string, GuardiaAgg>()
    function ensure(cs_id: string): GuardiaAgg {
      let a = aggs.get(cs_id)
      if (!a) {
        const nome = profilesById.get(cs_id)?.name ?? null
        a = emptyAgg(cs_id, nome)
        aggs.set(cs_id, a)
      }
      return a
    }

    // ─── 6. Acumula carteira + churn ─────────────────────────────────────
    const now = Date.now()
    for (const p of profiles) {
      if (!p.guardia_cs_id) continue
      const a = ensure(p.guardia_cs_id)
      const estagio = p.estagio || ""

      if (ESTAGIOS_ATIVOS.has(estagio)) {
        a.carteira_total++
        if (estagio === "acompanhamento") a.carteira_acomp++
        else if (estagio === "onboarding") a.carteira_onb++
        else if (estagio.includes("renov")) a.carteira_em_renov++
        else if (estagio === "pausada") a.carteira_pausada++

        // Produto type
        const prod = (p.produto || "").toLowerCase()
        if (prod.startsWith("aurora")) a.auroras++
        else if (prod.startsWith("mentoria") || prod.startsWith("pda")) a.mentorias++

        // Tier (de cs_assignments) — fallback "entrada" se não tiver assignment
        const tier = tierByMentee.get(p.id) ?? "entrada"
        if (tier === "top_tier") a.tier_top++
        else if (tier === "mediano") a.tier_mediano++
        else a.tier_entrada++

        // Health da carteira ativa
        const h = latestHealthByMentee.get(p.id)
        if (h && h.score !== null) a.scores.push(Number(h.score))

        // Engajamento (calls)
        const ult = ultimaCallPorMentee.get(p.id)
        if (!ult) {
          a.sem_call++
        } else {
          const diff = (now - new Date(ult).getTime()) / MS_DAY
          if (diff <= 7) a.com_call_7d++
          if (diff <= 30) a.com_call_30d++
        }

        // Streak (consistência de cadastro de revenue)
        const streak = streakByMentee.get(p.id)
        if (streak !== undefined) a.streak_atuais.push(streak)

        // Revenue records: atingimento + crescimento real
        const ating = atingimentoUltimoMes(p.id)
        if (ating !== null) a.atingimentos.push(ating)
        const cresc = crescimentoUltimo(p.id)
        if (cresc !== null) a.crescimentos.push(cresc)
        if (temCadastroRecente(p.id)) a.com_cadastro_60d++

        // Inadimplência
        if (inadimplentesByMentee.has(p.id)) a.inadimplentes++
      } else if (ESTAGIO_CHURN.has(estagio)) {
        a.churn_total++
      }
    }

    // ─── 6b. Alertas abertos por guardiã ────────────────────────────────
    for (const al of alerts) {
      if (!al.cs_id) continue
      const a = ensure(al.cs_id)
      a.alertas_abertos++
      if (al.severity === "alta") a.alertas_alta++
    }

    // ─── 7. Renovations ─────────────────────────────────────────────────
    for (const r of renewalsAll) {
      if (!r.cs_id) continue
      const a = ensure(r.cs_id)
      a.renov_total++
      if (r.status === "completa") a.renov_completa++
      if (r.status === "cancelada") a.renov_cancelada++
      if (r.tipo === "ascensao") a.ascensoes++
    }

    // ─── 8. Forms (CSAT/NPS/Checkup) ─────────────────────────────────────
    for (const r of formsResponses) {
      const d = r.data || {}
      const csId = d["cs_id"] as string | undefined

      if (r.form_id === FORM_IDS.csat_acompanhamento) {
        if (!csId) continue
        const m = avg4(d, CSAT_ACOMP_FIELDS)
        if (m !== null) ensure(csId).csat_acomp_medias.push(m)
      } else if (r.form_id === FORM_IDS.csat_onboarding) {
        if (!csId) continue
        const m = avg4(d, CSAT_ONB_FIELDS)
        if (m !== null) ensure(csId).csat_onb_medias.push(m)
      } else if (r.form_id === FORM_IDS.nps) {
        if (!csId) continue
        const s = num(d["nps_score"])
        if (s !== null) ensure(csId).nps_scores.push(s)
      } else if (r.form_id === FORM_IDS.checkup_mensal) {
        // Checkup vem pela trilha — descobrir guardiã via profile
        // SÓ usamos pra NPS aqui; evolução agora vem de revenue_records (mais robusto)
        const menteeId = d["trilha_id"] as string | undefined
        if (!menteeId) continue
        const mentee = profilesById.get(menteeId)
        if (!mentee || !mentee.guardia_cs_id) continue
        const a = ensure(mentee.guardia_cs_id)
        const score = num(d["nps_score"])
        if (score !== null) a.nps_check_scores.push(score)
      }
    }

    // ─── 9. Computa eixos normalizados por guardia ───────────────────────
    interface GuardiaScored {
      cs_id: string
      nome: string | null
      carteira: {
        total: number
        acompanhamento: number
        onboarding: number
        em_renovacao: number
        pausada: number
        auroras: number
        mentorias: number
        churn_total: number
        // Tier (cs_assignments)
        tier_entrada: number
        tier_mediano: number
        tier_top: number
      }
      saude: { media: number; n: number; eixo: number }
      engajamento: {
        com_call_7d: number
        com_call_30d: number
        sem_call: number
        pct_30d: number
        streak_medio: number
        streak_n: number
        eixo: number
      }
      satisfacao: {
        csat_acomp_media: number | null
        csat_acomp_n: number
        csat_onb_media: number | null
        csat_onb_n: number
        nps_score: number | null
        nps_n: number
        eixo: number
      }
      retencao: {
        renov_total: number
        renov_completa: number
        renov_cancelada: number
        ascensoes: number
        taxa_renov: number | null
        churn_rate: number
        eixo: number
      }
      evolucao: {
        atingimento_medio: number | null
        atingimento_n: number
        crescimento_medio: number | null
        crescimento_n: number
        cadastro_60d: number
        pct_cadastro_60d: number
        eixo: number
      }
      operacional: {
        alertas_abertos: number
        alertas_alta: number
        inadimplentes: number
        // Alertas por trilha ativa — sinal de carga
        alertas_por_mentee: number
      }
      score_geral: number
      ranking?: number
    }

    const scored: GuardiaScored[] = []

    for (const a of aggs.values()) {
      if (a.carteira_total === 0 && a.renov_total === 0) continue // sem dados úteis

      const scoreMedia = a.scores.length > 0 ? a.scores.reduce((s, x) => s + x, 0) / a.scores.length : 0
      const pct30 = a.carteira_total > 0 ? (a.com_call_30d / a.carteira_total) * 100 : 0

      // Satisfação composta
      const csatAcompMedia =
        a.csat_acomp_medias.length > 0
          ? a.csat_acomp_medias.reduce((s, x) => s + x, 0) / a.csat_acomp_medias.length
          : null
      const csatOnbMedia =
        a.csat_onb_medias.length > 0
          ? a.csat_onb_medias.reduce((s, x) => s + x, 0) / a.csat_onb_medias.length
          : null
      const npsScores = [...a.nps_scores, ...a.nps_check_scores]
      let npsScore: number | null = null
      if (npsScores.length > 0) {
        const prom = npsScores.filter((s) => s >= 9).length
        const det = npsScores.filter((s) => s <= 6).length
        npsScore = ((prom - det) / npsScores.length) * 100
      }
      // Normaliza satisfação 0-100 (peso por n)
      const partes: { v: number; w: number }[] = []
      if (csatAcompMedia !== null)
        partes.push({ v: ((csatAcompMedia - 1) / 4) * 100, w: a.csat_acomp_medias.length })
      if (csatOnbMedia !== null)
        partes.push({ v: ((csatOnbMedia - 1) / 4) * 100, w: a.csat_onb_medias.length })
      if (npsScore !== null) partes.push({ v: (npsScore + 100) / 2, w: npsScores.length })
      const eixoSat =
        partes.length > 0
          ? partes.reduce((s, p) => s + p.v * p.w, 0) / partes.reduce((s, p) => s + p.w, 0)
          : 0

      // Retenção
      const taxaRenov = a.renov_total > 0 ? a.renov_completa / a.renov_total : null
      const churnRate =
        a.carteira_total + a.churn_total > 0
          ? a.churn_total / (a.carteira_total + a.churn_total)
          : 0
      // Eixo retenção: 70% taxa de renovação completa, 30% (1 - churn rate)
      const eixoRet =
        (taxaRenov !== null ? taxaRenov * 100 : 50) * 0.7 + (1 - churnRate) * 100 * 0.3

      // ─── EVOLUÇÃO REAL via revenue_records ─────────────────────────
      // 50% atingimento médio (cap 150% pra outliers)
      // 30% crescimento médio (cap +50%/-50%)
      // 20% pct trilhas cadastrando nos últimos 60d (consistência)
      const atinMedio =
        a.atingimentos.length > 0
          ? a.atingimentos.reduce((s, x) => s + Math.min(x, 200), 0) / a.atingimentos.length
          : null
      const crescMedio =
        a.crescimentos.length > 0
          ? a.crescimentos.reduce((s, x) => s + clamp(x, -100, 100), 0) / a.crescimentos.length
          : null
      const pctCadastro = a.carteira_total > 0 ? (a.com_cadastro_60d / a.carteira_total) * 100 : 0

      // Normaliza cada componente 0-100
      const eixoAting = atinMedio !== null ? clamp((atinMedio / 150) * 100, 0, 100) : 50 // fallback neutro 50
      const eixoCresc = crescMedio !== null ? clamp(50 + crescMedio, 0, 100) : 50
      const eixoConsist = pctCadastro
      const eixoEvol = eixoAting * 0.5 + eixoCresc * 0.3 + eixoConsist * 0.2

      // Streak médio (consistência)
      const streakMedio =
        a.streak_atuais.length > 0
          ? a.streak_atuais.reduce((s, x) => s + x, 0) / a.streak_atuais.length
          : 0

      // Alertas por trilha — quanto menor, melhor (carga operacional)
      const alertasPorMentee =
        a.carteira_total > 0 ? a.alertas_abertos / a.carteira_total : 0

      // Score geral: pesos fixos
      const score =
        scoreMedia * 0.25 +
        pct30 * 0.2 +
        eixoSat * 0.25 +
        eixoRet * 0.2 +
        eixoEvol * 0.1

      scored.push({
        cs_id: a.cs_id,
        nome: a.nome,
        carteira: {
          total: a.carteira_total,
          acompanhamento: a.carteira_acomp,
          onboarding: a.carteira_onb,
          em_renovacao: a.carteira_em_renov,
          pausada: a.carteira_pausada,
          auroras: a.auroras,
          mentorias: a.mentorias,
          churn_total: a.churn_total,
          tier_entrada: a.tier_entrada,
          tier_mediano: a.tier_mediano,
          tier_top: a.tier_top,
        },
        saude: {
          media: Number(scoreMedia.toFixed(1)),
          n: a.scores.length,
          eixo: Number(scoreMedia.toFixed(1)),
        },
        engajamento: {
          com_call_7d: a.com_call_7d,
          com_call_30d: a.com_call_30d,
          sem_call: a.sem_call,
          pct_30d: Number(pct30.toFixed(1)),
          streak_medio: Number(streakMedio.toFixed(2)),
          streak_n: a.streak_atuais.length,
          eixo: Number(pct30.toFixed(1)),
        },
        satisfacao: {
          csat_acomp_media: csatAcompMedia !== null ? Number(csatAcompMedia.toFixed(2)) : null,
          csat_acomp_n: a.csat_acomp_medias.length,
          csat_onb_media: csatOnbMedia !== null ? Number(csatOnbMedia.toFixed(2)) : null,
          csat_onb_n: a.csat_onb_medias.length,
          nps_score: npsScore !== null ? Number(npsScore.toFixed(1)) : null,
          nps_n: npsScores.length,
          eixo: Number(eixoSat.toFixed(1)),
        },
        retencao: {
          renov_total: a.renov_total,
          renov_completa: a.renov_completa,
          renov_cancelada: a.renov_cancelada,
          ascensoes: a.ascensoes,
          taxa_renov: taxaRenov !== null ? Number((taxaRenov * 100).toFixed(1)) : null,
          churn_rate: Number((churnRate * 100).toFixed(1)),
          eixo: Number(eixoRet.toFixed(1)),
        },
        evolucao: {
          atingimento_medio: atinMedio !== null ? Number(atinMedio.toFixed(1)) : null,
          atingimento_n: a.atingimentos.length,
          crescimento_medio: crescMedio !== null ? Number(crescMedio.toFixed(1)) : null,
          crescimento_n: a.crescimentos.length,
          cadastro_60d: a.com_cadastro_60d,
          pct_cadastro_60d: Number(pctCadastro.toFixed(1)),
          eixo: Number(eixoEvol.toFixed(1)),
        },
        operacional: {
          alertas_abertos: a.alertas_abertos,
          alertas_alta: a.alertas_alta,
          inadimplentes: a.inadimplentes,
          alertas_por_mentee: Number(alertasPorMentee.toFixed(2)),
        },
        score_geral: Number(score.toFixed(1)),
      })
    }

    // ─── 10. Ranking ─────────────────────────────────────────────────────
    scored.sort((a, b) => b.score_geral - a.score_geral)
    scored.forEach((g, i) => (g.ranking = i + 1))

    // ─── 11. Benchmark do time ───────────────────────────────────────────
    const eixos = {
      saude: scored.map((g) => g.saude.eixo),
      engajamento: scored.map((g) => g.engajamento.eixo),
      satisfacao: scored.map((g) => g.satisfacao.eixo),
      retencao: scored.map((g) => g.retencao.eixo),
      evolucao: scored.map((g) => g.evolucao.eixo),
    }

    function stats(arr: number[]) {
      if (arr.length === 0) return { media: 0, mediana: 0, max: 0, min: 0 }
      return {
        media: Number((arr.reduce((s, x) => s + x, 0) / arr.length).toFixed(1)),
        mediana: Number(median(arr).toFixed(1)),
        max: Number(Math.max(...arr).toFixed(1)),
        min: Number(Math.min(...arr).toFixed(1)),
      }
    }

    const benchmark = {
      total_guardias: scored.length,
      carteira_ativa_total: scored.reduce((s, g) => s + g.carteira.total, 0),
      score_geral: stats(scored.map((g) => g.score_geral)),
      saude: stats(eixos.saude),
      engajamento: stats(eixos.engajamento),
      satisfacao: stats(eixos.satisfacao.filter((x) => x > 0)),
      retencao: stats(eixos.retencao),
      evolucao: stats(eixos.evolucao.filter((x) => x > 0)),
      top: scored.slice(0, 3).map((g) => ({ cs_id: g.cs_id, nome: g.nome, score: g.score_geral })),
      bottom: scored
        .slice(-3)
        .reverse()
        .map((g) => ({ cs_id: g.cs_id, nome: g.nome, score: g.score_geral })),
    }

    return NextResponse.json({
      benchmark,
      guardias: scored,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro inesperado" },
      { status: 500 },
    )
  }
}
