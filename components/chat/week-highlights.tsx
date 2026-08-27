"use client"

import { useEffect, useState } from "react"
import {
  AlertTriangle, Trophy, Calendar, CalendarPlus, RefreshCw, ArrowRight,
  DollarSign, MessageCircle, Target,
} from "lucide-react"

export interface Highlight {
  kind:
    | "evento_passado" | "evento_futuro" | "anomalia" | "vitoria" | "ponto_atencao"
    | "venda_top" | "oportunidade" | "pauta_comercial" | "meta_diaria"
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

interface Props { onAskFromAction?: (q: string) => void }
type Tab = "comercial" | "geral"

const SEV_COLOR: Record<string, string> = {
  alta: "border-rose-500/30 bg-rose-500/[0.06] text-rose-200",
  media: "border-amber-500/30 bg-amber-500/[0.05] text-amber-200",
  baixa: "border-white/[0.08] bg-white/[0.02] text-zinc-300",
}
const KIND_LABEL: Record<Highlight["kind"], string> = {
  anomalia: "Anomalia", vitoria: "Vitória", venda_top: "Venda top",
  oportunidade: "Oportunidade", pauta_comercial: "Pauta #qg",
  meta_diaria: "Meta diária", evento_passado: "Evento",
  evento_futuro: "Próximo", ponto_atencao: "Atenção",
}

function _kindIcon(k: Highlight["kind"]) {
  switch (k) {
    case "anomalia": case "ponto_atencao": return AlertTriangle
    case "vitoria": return Trophy
    case "venda_top": return DollarSign
    case "oportunidade": case "meta_diaria": return Target
    case "pauta_comercial": return MessageCircle
    case "evento_futuro": return CalendarPlus
    default: return Calendar
  }
}

function _fmtDate(iso: string): string {
  try {
    const d = new Date(iso + (iso.includes("T") ? "" : "T03:00:00Z"))
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })
  } catch { return iso.slice(0, 10) }
}

interface ApiResp {
  highlights: Highlight[]
  comercial: Highlight[]
  geral: Highlight[]
  counts: { total: number; comercial: number; geral: number }
}

export function WeekHighlights({ onAskFromAction }: Props) {
  const [data, setData] = useState<ApiResp | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("comercial")

  async function refresh() {
    setLoading(true); setError(null)
    try {
      const r = await fetch("/api/highlights")
      if (!r.ok) {
        setData(null)
        setError(r.status === 401 ? "Faça login" : `HTTP ${r.status}`)
        return
      }
      setData(await r.json() as ApiResp)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro")
    } finally { setLoading(false) }
  }
  useEffect(() => { refresh() }, [])

  const items = data ? (tab === "comercial" ? data.comercial : data.geral) : []
  const countCom = data?.counts.comercial ?? 0
  const countGer = data?.counts.geral ?? 0

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-l border-white/[0.06] bg-black/30 backdrop-blur">
      <div className="shrink-0 border-b border-white/[0.06]">
        <div className="flex h-12 items-center justify-between px-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.15em] text-zinc-500">Acontecimentos</div>
            <div className="text-[10px] text-zinc-600">Últimos + próximos 7d</div>
          </div>
          <button onClick={refresh} title="Atualizar"
            className="rounded p-1.5 text-zinc-500 transition-colors hover:bg-white/[0.04] hover:text-zinc-200">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        <div className="flex gap-1 px-3 pb-2">
          <button onClick={() => setTab("comercial")}
            className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium uppercase tracking-wider transition-colors ${
              tab === "comercial" ? "bg-white/[0.06] text-zinc-100" : "text-zinc-500 hover:bg-white/[0.03] hover:text-zinc-300"
            }`}>
            Comercial
            {countCom > 0 && <span className="ml-1.5 rounded bg-emerald-500/15 px-1 text-[9px] text-emerald-300">{countCom}</span>}
          </button>
          <button onClick={() => setTab("geral")}
            className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium uppercase tracking-wider transition-colors ${
              tab === "geral" ? "bg-white/[0.06] text-zinc-100" : "text-zinc-500 hover:bg-white/[0.03] hover:text-zinc-300"
            }`}>
            Geral
            {countGer > 0 && <span className="ml-1.5 rounded bg-white/[0.06] px-1 text-[9px] text-zinc-400">{countGer}</span>}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {error ? (
          <div className="rounded border border-rose-500/20 bg-rose-500/[0.04] p-2 text-[10.5px] text-rose-300">{error}</div>
        ) : loading && !data ? (
          <div className="px-1 py-4 text-[11px] text-zinc-600">Carregando…</div>
        ) : items.length === 0 ? (
          <div className="px-1 py-4 text-[11px] text-zinc-600">
            {tab === "comercial"
              ? "Sem novidades comerciais nos últimos 7 dias. Pautas e vendas top aparecem aqui quando o time discutir no #qg-vendas e bots reportarem em #novas-vendas."
              : "Sem acontecimentos gerais relevantes."}
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((h, i) => {
              const Icon = _kindIcon(h.kind)
              const cls = SEV_COLOR[h.severity ?? "baixa"]
              return (
                <li key={i} className={`rounded-lg border p-2.5 transition-colors ${cls}`}>
                  <div className="flex items-start gap-2">
                    <Icon className="mt-0.5 h-3 w-3 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center justify-between gap-1 text-[9.5px] uppercase tracking-[0.12em] opacity-70">
                        <span>{KIND_LABEL[h.kind]}</span>
                        <span className="font-mono">{_fmtDate(h.date)}</span>
                      </div>
                      <div className="text-[12px] font-medium leading-snug">{h.title}</div>
                      {h.description && (
                        <div className="mt-1 text-[10.5px] leading-relaxed opacity-80">{h.description}</div>
                      )}
                      {h.autor && <div className="mt-1 text-[10px] opacity-60">— {h.autor}</div>}
                      {h.tags && h.tags.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {h.tags.slice(0, 4).map((t) => (
                            <span key={t} className="rounded bg-black/30 px-1.5 py-0.5 text-[9px] tracking-wide opacity-80">#{t}</span>
                          ))}
                        </div>
                      )}
                      {h.action_suggestion && (
                        <div className="mt-2 rounded bg-black/30 p-1.5">
                          <div className="mb-0.5 text-[9.5px] uppercase tracking-wider opacity-60">Sugestão</div>
                          <div className="text-[10.5px] leading-snug">{h.action_suggestion}</div>
                          {onAskFromAction && (
                            <button
                              onClick={() => onAskFromAction(
                                h.metric
                                  ? `Por que ${h.metric} apresentou anomalia? Investigar com playbook ${h.playbook ?? ""}`.trim()
                                  : `Me conta mais sobre a pauta "${h.title}" — alguém propôs ação?`
                              )}
                              className="mt-1.5 flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300">
                              Investigar no chat <ArrowRight className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
