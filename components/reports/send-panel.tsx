"use client"

import { useState } from "react"
import { Download, Send, Copy, Check, Loader2 } from "lucide-react"
import type { ReportType, ReportScope, PeriodItem } from "./types"

interface Props {
  period: PeriodItem | undefined
  type: ReportType
  scope: ReportScope
  weekParam?: "this" | "last"
  onSent: () => void
  sent: boolean
}

export function SendPanel({ period, type, scope, weekParam = "this", onSent, sent }: Props) {
  const [note, setNote] = useState("")
  const [copied, setCopied] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const input = "w-full rounded-[9px] border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-[12.5px] text-zinc-200 outline-none placeholder-zinc-600 focus:border-zinc-400/35 mt-1.5"

  function handleCopyLink() {
    const url = `${window.location.origin}/reports?type=${type}&scope=${scope}&id=${period?.id ?? ""}`
    navigator.clipboard.writeText(url).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  async function handlePostSlack() {
    if (posting || type !== "Semanal") return
    setPosting(true); setError(null)
    try {
      const res = await fetch("/api/reports/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ week: weekParam, note }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`)
      onSent()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao postar")
    } finally {
      setPosting(false)
    }
  }

  return (
    <aside
      className="flex h-full w-[248px] shrink-0 flex-col border-l border-white/[0.07]"
      style={{ background: "rgba(255,255,255,.008)" }}
    >
      <div className="border-b border-white/[0.07] px-4 py-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Enviar relatório</p>
        <p className="mt-0.5 text-[11px] text-zinc-600">{type} · {period?.range ?? "—"}</p>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <label className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Nota (opcional)</label>
          <textarea
            className={`${input} resize-none`}
            rows={3}
            placeholder="Comentário que vai junto no post do Slack..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <button
            onClick={handlePostSlack}
            disabled={posting || type !== "Semanal"}
            className="flex h-9 items-center justify-center gap-2 rounded-[9px] text-[12.5px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ background: "#fafafa", color: "#0a0a0a" }}
          >
            {posting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {posting ? "Postando..." : "Postar no Slack"}
          </button>
          <button
            onClick={() => window.print()}
            className="flex h-9 items-center justify-center gap-2 rounded-[9px] border border-white/[0.07] bg-white/[0.025] text-[12.5px] font-semibold text-zinc-300 transition-colors hover:bg-white/[0.04]"
          >
            <Download className="h-3.5 w-3.5" /> Exportar PDF
          </button>
          <button
            onClick={handleCopyLink}
            className="flex h-9 items-center justify-center gap-2 rounded-[9px] border border-white/[0.07] bg-white/[0.025] text-[12.5px] font-semibold text-zinc-300 transition-colors hover:bg-white/[0.04]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copiado!" : "Copiar link"}
          </button>
        </div>

        {type !== "Semanal" && (
          <p className="text-[10.5px] text-zinc-600">Post no Slack disponível para o relatório semanal.</p>
        )}
        {error && (
          <div className="rounded-xl border-t-2 border-t-rose-500/40 p-3 text-[11.5px] text-rose-300" style={{ background: "rgba(244,63,94,.07)" }}>
            {error}
          </div>
        )}
        {sent && !error && (
          <div className="rounded-2xl border-t-2 border-t-emerald-500/40 p-3" style={{ background: "rgba(34,197,94,.07)" }}>
            <div className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-400">Postado</div>
            <div className="text-[11.5px] text-zinc-400">Relatório enviado para o canal do time no Slack.</div>
          </div>
        )}
      </div>

      <div className="border-t border-white/[0.07] p-4">
        <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Histórico de envios</p>
        <p className="text-[11px] text-zinc-600">Registro de envios será listado aqui (em breve).</p>
      </div>
    </aside>
  )
}
