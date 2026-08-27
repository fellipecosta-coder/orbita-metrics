"use client"

import { useEffect, useState } from "react"
import { RefreshCw, Play, CheckCircle, AlertCircle, Clock } from "lucide-react"

interface BriefingRow {
  data: string
  status: "ok" | "partial" | "failed"
  generated_at: string
  generation_duration_ms: number | null
  payload: {
    _meta?: { metricas_computadas?: number; metricas_falhas?: number }
    anomalias?: unknown[]
    metricas_diarias?: Record<string, unknown>
  }
}

export default function BriefingsAdminPage() {
  const [rows, setRows] = useState<BriefingRow[]>([])
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [backfillDate, setBackfillDate] = useState("")
  const [lastMsg, setLastMsg] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/briefings")
      const j = await res.json()
      if (res.ok) setRows(j.briefings ?? [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function runBriefing(date?: string) {
    setRunning(true)
    setLastMsg(null)
    try {
      const url = date
        ? `/api/admin/briefings/generate?data=${date}`
        : "/api/admin/briefings/generate"
      const res = await fetch(url, { method: "POST" })
      const j = await res.json()
      if (res.ok) {
        setLastMsg(`✓ Briefing ${j.data} gerado — ${j.metricas_computadas} métricas, ${j.anomalias} anomalias (${j.duration_ms}ms)`)
        await load()
      } else {
        setLastMsg(`✗ Erro: ${j.error ?? "falha desconhecida"}`)
      }
    } catch (e) {
      setLastMsg(`✗ ${e instanceof Error ? e.message : "erro de rede"}`)
    } finally {
      setRunning(false)
    }
  }

  const statusIcon = (s: BriefingRow["status"]) => {
    if (s === "ok") return <CheckCircle className="h-3 w-3 text-emerald-400" />
    if (s === "partial") return <Clock className="h-3 w-3 text-amber-400" />
    return <AlertCircle className="h-3 w-3 text-rose-400" />
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <p className="text-[11px] text-zinc-500">
          Briefings diários pré-computados às 06:00 BRT (Vercel Cron). Geram contexto inicial do Claude.
        </p>
        <div className="ml-auto flex items-center gap-2">
          <input
            type="date"
            value={backfillDate}
            onChange={(e) => setBackfillDate(e.target.value)}
            className="rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5 text-[11px] text-zinc-300 outline-none focus:border-white/[0.18]"
            title="Backfill data específica"
          />
          <button
            onClick={() => runBriefing(backfillDate || undefined)}
            disabled={running}
            className="flex items-center gap-1.5 rounded-md bg-white/[0.06] px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50"
          >
            {running ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            {backfillDate ? `Gerar ${backfillDate}` : "Gerar hoje"}
          </button>
        </div>
      </div>

      {lastMsg && (
        <div className={`mb-4 rounded-md px-3 py-2 text-[11px] ${lastMsg.startsWith("✓") ? "bg-emerald-900/30 text-emerald-300" : "bg-rose-900/30 text-rose-300"}`}>
          {lastMsg}
        </div>
      )}

      {loading ? (
        <p className="text-[12px] text-zinc-500">Carregando…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
          <table className="w-full text-left text-[11.5px]">
            <thead className="border-b border-white/[0.06] bg-white/[0.02] text-[10px] uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 py-2">Data</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Métricas</th>
                <th className="px-3 py-2">Anomalias</th>
                <th className="px-3 py-2">Duração</th>
                <th className="px-3 py-2">Gerado em</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.data} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-zinc-300">{r.data}</td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5">
                      {statusIcon(r.status)}
                      <span className="text-zinc-400">{r.status}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-zinc-400">
                    {r.payload._meta?.metricas_computadas ?? Object.keys(r.payload.metricas_diarias ?? {}).length}
                    {r.payload._meta?.metricas_falhas ? (
                      <span className="ml-1 text-amber-400">({r.payload._meta.metricas_falhas} falhas)</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-zinc-400">
                    {(r.payload.anomalias ?? []).length}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-zinc-400">
                    {r.generation_duration_ms != null ? `${r.generation_duration_ms}ms` : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-zinc-500">
                    {r.generated_at ? new Date(r.generated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-zinc-500">
                    Nenhum briefing gerado ainda. Clique em &quot;Gerar hoje&quot; para executar manualmente.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
