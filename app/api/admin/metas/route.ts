// GET /api/admin/metas — metas cadastradas.
// Fork de portfólio: lê de lib/config.ts (em produção a origem é a tabela `metas`).
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"
import { METAS_SQUAD, METAS_SDR, METAS_CLOSER } from "@/lib/config"

export const runtime = "nodejs"

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const now = new Date()
  const ano = now.getFullYear()
  const mes = now.getMonth() + 1
  const linha = (metric: string, valor: number, observacao: string) => ({
    id: metric, metric, periodo: "mensal", ano, mes, trimestre: null, valor, observacao,
    criado_em: null, atualizado_em: null,
  })

  return NextResponse.json({
    metas: [
      linha("receita_vendas_novas", METAS_SQUAD.faturamento, "Meta do squad comercial"),
      linha("leads", METAS_SQUAD.leads, "Volume de leads"),
      linha("mqls", METAS_SQUAD.mqls, "Leads qualificados"),
      linha("agendamentos", METAS_SQUAD.agendamentos, "Reuniões agendadas"),
      linha("vendas", METAS_SQUAD.vendas, "Fechamentos"),
      ...Object.entries(METAS_SDR).map(([nome, m]) =>
        linha(`agendamentos_sdr_${nome.toLowerCase().replace(/\s+/g, "_")}`, m.agendamentos, `SDR ${nome}`),
      ),
      ...Object.entries(METAS_CLOSER).map(([nome, m]) =>
        linha(`faturamento_closer_${nome.toLowerCase().replace(/\s+/g, "_")}`, m.faturamento, `Closer ${nome}`),
      ),
    ],
    _source: "lib/config.ts (demo — sem banco)",
  })
}

export async function POST() {
  return NextResponse.json({ error: "Somente leitura nesta demo pública." }, { status: 403 })
}
