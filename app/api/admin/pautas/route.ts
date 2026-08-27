// GET /api/admin/pautas — pautas das reuniões comerciais.
// Fork de portfólio: pautas de exemplo, somente leitura.
import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth/server"

export const runtime = "nodejs"

const PAUTAS_DEMO = [
  {
    id: "p1", data: new Date().toISOString().slice(0, 10), autor: "Rafael Duarte",
    canal: "manual", texto_resumo: "Revisar propostas paradas há mais de 48h.",
    texto_original: "Revisar propostas paradas há mais de 48h.",
    tags: ["pipeline"], metricas_mencionadas: ["pipeline_aberto"],
    pessoas_mencionadas: null, importancia: 4, link_slack: null, criado_em: null,
  },
  {
    id: "p2", data: new Date().toISOString().slice(0, 10), autor: "Otávio Reis",
    canal: "manual", texto_resumo: "Ajustar roteiro de qualificação para leads score C.",
    texto_original: "Ajustar roteiro de qualificação para leads score C.",
    tags: ["qualificacao"], metricas_mencionadas: ["taxa_conversao_agendamento_venda"],
    pessoas_mencionadas: null, importancia: 3, link_slack: null, criado_em: null,
  },
]

export async function GET() {
  const user = await getAuthUser()
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  return NextResponse.json({ pautas: PAUTAS_DEMO })
}

export async function POST() {
  return NextResponse.json({ error: "Somente leitura nesta demo pública." }, { status: 403 })
}
