"use client"

import { useState } from "react"
import { Sparkles, RefreshCw } from "lucide-react"

interface AiSummary {
  sinal: "Fechou" | "Quente" | "Morno" | "Frio" | "No-show" | "Pendente"
  insight: string
  compromisso: string | null
  objecao_principal: string | null
  gerado_em: string
}

const SINAL_STYLE: Record<AiSummary["sinal"], string> = {
  Fechou:    "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  Quente:    "bg-orange-500/20 text-orange-300 border-orange-500/40",
  Morno:     "bg-amber-500/20 text-amber-300 border-amber-500/40",
  Frio:      "bg-sky-500/20 text-sky-300 border-sky-500/40",
  "No-show": "bg-red-500/20 text-red-300 border-red-500/40",
  Pendente:  "bg-zinc-500/20 text-zinc-400 border-zinc-500/40",
}

export function AiInsightsPanel({
  reuniaoId,
  initialSummary,
}: {
  reuniaoId: string
  initialSummary: AiSummary | null
}) {
  const [summary, setSummary] = useState<AiSummary | null>(initialSummary)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function generate() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/reunioes/${reuniaoId}/summarize`, { method: "POST" })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? "Erro ao gerar insights")
      setSummary(j.summary)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro desconhecido")
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <span className="text-sm font-semibold text-zinc-200">Insights IA</span>
          {summary && (
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${SINAL_STYLE[summary.sinal]}`}>
              {summary.sinal}
            </span>
          )}
        </div>
        <button
          onClick={generate}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-md border border-white/[0.08] px-3 py-1.5 text-[11px] text-zinc-400 hover:border-white/[0.18] hover:text-zinc-200 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Gerando…" : summary ? "Regenerar" : "Gerar insights"}
        </button>
      </div>

      {error && (
        <p className="text-[11px] text-rose-400">{error}</p>
      )}

      {!summary && !loading && !error && (
        <p className="text-[12px] text-zinc-500">
          Clique em &quot;Gerar insights&quot; para que a IA extraia o sinal de fechamento,
          o próximo passo e a principal objeção desta sessão.
        </p>
      )}

      {summary && (
        <div className="space-y-3">
          <p className="text-sm text-zinc-300 leading-relaxed">{summary.insight}</p>

          {summary.compromisso && (
            <div className="rounded-lg border border-purple-500/20 bg-purple-500/[0.06] px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-purple-400 mb-1">
                Próximo passo
              </p>
              <p className="text-[12px] text-zinc-300">{summary.compromisso}</p>
            </div>
          )}

          {summary.objecao_principal && (
            <div className="rounded-lg border border-rose-500/20 bg-rose-500/[0.06] px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-400 mb-1">
                Principal objeção
              </p>
              <p className="text-[12px] text-zinc-300">{summary.objecao_principal}</p>
            </div>
          )}

          <p className="text-[10px] text-zinc-600">
            Gerado em {new Date(summary.gerado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
          </p>
        </div>
      )}
    </section>
  )
}
