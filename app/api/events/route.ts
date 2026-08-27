// GET /api/events?start_date=&end_date= — eventos de negócio na janela.
//
// Fork de portfólio: eventos sintéticos (campanhas, feriados, mudanças de meta)
// que servem para anotar os gráficos temporais.

import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { rng, seedFrom, weighted } from "@/lib/demo/rng"

export const runtime = "nodejs"

const TIPOS = ["campanha", "externo", "meta_change", "operacional"] as const
const MODELOS: Record<string, string[]> = {
  campanha: ["Campanha de aniversário", "Black April", "Sprint de fim de mês", "Reativação de base"],
  externo: ["Feriado nacional", "Recesso escolar", "Semana de eventos do setor"],
  meta_change: ["Revisão de meta trimestral", "Nova meta individual de closers"],
  operacional: ["Treinamento de pré-vendas", "Troca de script de abordagem", "Novo roteiro de qualificação"],
}

export async function GET(req: Request) {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const u = new URL(req.url)
  const start_date = u.searchParams.get("start_date")
  const end_date = u.searchParams.get("end_date")
  if (!start_date || !end_date) {
    return NextResponse.json(
      { error: "start_date e end_date são obrigatórios (YYYY-MM-DD)" },
      { status: 400 },
    )
  }

  const next = rng(seedFrom(start_date + end_date))
  const dias = Math.max(
    1,
    Math.round(
      (new Date(end_date + "T00:00:00").getTime() - new Date(start_date + "T00:00:00").getTime()) /
        86400000,
    ),
  )
  const n = Math.min(12, Math.max(2, Math.round(dias / 9)))

  const events = Array.from({ length: n }, (_, i) => {
    const tipo = weighted(next(), TIPOS, [38, 24, 16, 22])
    const opcoes = MODELOS[tipo]
    const offset = Math.floor(next() * dias)
    const d = new Date(start_date + "T00:00:00")
    d.setDate(d.getDate() + offset)
    const iso = d.toISOString().slice(0, 10)
    return {
      id: `E-${i}`,
      titulo: opcoes[Math.floor(next() * opcoes.length)],
      descricao: "Evento sintético da demo — anota o gráfico temporal.",
      tipo,
      dominio: "comercial",
      data_inicio: iso,
      data_fim: null,
      fonte: "demo",
      impacto_esperado: weighted(next(), ["alto", "medio", "baixo"], [22, 48, 30]),
      metricas_afetadas: ["receita_vendas_novas"],
      pessoas_envolvidas: null,
      link_externo: null,
    }
  }).sort((a, b) => a.data_inicio.localeCompare(b.data_inicio))

  return NextResponse.json({
    events,
    total: events.length,
    period: { start: start_date, end: end_date },
  })
}
