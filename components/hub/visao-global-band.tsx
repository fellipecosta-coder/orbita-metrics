"use client"

// Faixa "Metas por janela" do Hub — visão global concisa em 4 janelas
// (semana/mês/trimestre/ano) com realizado vs meta + pace + projeção.
// Consome GET /api/v2/visao-global (motor de metas por dias úteis).
//
// Autocontido e aditivo: faz o próprio fetch e degrada gracioso (some em erro),
// pra NUNCA quebrar o Hub. Reusa só a linguagem visual (glass-card, tabular-nums).

import { useEffect, useState } from "react"
import { apiPyGet } from "@/lib/api-py"

type Pace = "adiantado" | "no_alvo" | "atrasado" | "inicio" | "sem_meta"

interface Janela {
  janela: string
  inicio: string
  fim: string
  realizado: number
  meta: number | null
  pct_meta: number | null
  alvo_ate_agora: number | null
  pace: Pace
  pace_delta: number | null
  projecao: number | null
  ritmo_necessario_dia_util: number | null
  dias_uteis: { total: number; elapsed: number; remaining: number }
}
interface VisaoGlobal {
  gerado_em: string
  hoje: string
  meta_fonte: string
  janelas: Record<JanelaKey, Janela>
}
type JanelaKey = "semana" | "mes" | "trimestre" | "ano"

const ORDER: JanelaKey[] = ["semana", "mes", "trimestre", "ano"]
const LABEL: Record<JanelaKey, string> = {
  semana: "Semana",
  mes: "Mês",
  trimestre: "Trimestre",
  ano: "Ano",
}

const PACE_UI: Record<Pace, { label: string; text: string; bar: string }> = {
  adiantado: { label: "adiantado", text: "text-emerald-400", bar: "bg-emerald-400" },
  no_alvo: { label: "no alvo", text: "text-sky-400", bar: "bg-sky-400" },
  atrasado: { label: "atrasado", text: "text-rose-400", bar: "bg-rose-400" },
  inicio: { label: "início", text: "text-zinc-400", bar: "bg-zinc-500" },
  sem_meta: { label: "sem meta", text: "text-zinc-500", bar: "bg-zinc-600" },
}

function fmtBRL(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}

function Card({ jk, j }: { jk: JanelaKey; j: Janela }) {
  const ui = PACE_UI[j.pace]
  const pctFill = j.pct_meta != null ? Math.min(Math.max(j.pct_meta * 100, 0), 100) : 0
  // posição do alvo pro-rateado (= dias úteis decorridos / total)
  const alvoPct = j.dias_uteis.total > 0 ? (j.dias_uteis.elapsed / j.dias_uteis.total) * 100 : 0

  return (
    <div className="glass-card relative flex flex-col overflow-hidden p-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{LABEL[jk]}</p>
        <span className="text-[10px] tabular-nums text-zinc-600">
          {j.dias_uteis.elapsed}/{j.dias_uteis.total} d.úteis
        </span>
      </div>

      <div className="mt-2 flex items-end justify-between gap-2">
        <span className="text-[22px] font-bold leading-none tracking-tight tabular-nums text-zinc-50">
          {fmtBRL(j.realizado)}
        </span>
        <span className={`text-[11px] font-semibold ${ui.text}`}>
          {j.pct_meta != null ? `${Math.round(j.pct_meta * 100)}%` : ui.label}
        </span>
      </div>

      {j.meta != null ? (
        <>
          {/* barra de progresso + marcador do alvo pro-rateado */}
          <div className="relative mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div className={`h-full rounded-full ${ui.bar}`} style={{ width: `${pctFill}%` }} />
            <div
              className="absolute top-0 h-full w-px bg-white/40"
              style={{ left: `${Math.min(alvoPct, 100)}%` }}
              title="alvo pro-rateado (dias úteis)"
            />
          </div>
          <p className="mt-2 text-[10.5px] tabular-nums text-zinc-500">
            meta {fmtBRL(j.meta)}
            {j.ritmo_necessario_dia_util != null && j.ritmo_necessario_dia_util > 0 && (
              <> · ritmo {fmtBRL(j.ritmo_necessario_dia_util)}/d.útil</>
            )}
          </p>
          <p className="mt-0.5 text-[10.5px] tabular-nums text-zinc-600">
            <span className={ui.text}>{ui.label}</span>
            {j.projecao != null && <> · projeção {fmtBRL(j.projecao)}</>}
          </p>
        </>
      ) : (
        <p className="mt-3 text-[10.5px] tabular-nums text-zinc-600">
          meta não definida{j.projecao != null && <> · projeção {fmtBRL(j.projecao)}</>}
        </p>
      )}
    </div>
  )
}

function Skeleton() {
  return (
    <>
      {ORDER.map((k) => (
        <div key={k} className="glass-card flex min-h-[120px] animate-pulse flex-col gap-3 p-4">
          <div className="h-2 w-16 rounded bg-white/[0.06]" />
          <div className="h-5 w-24 rounded bg-white/[0.08]" />
          <div className="mt-auto h-1.5 w-full rounded-full bg-white/[0.05]" />
        </div>
      ))}
    </>
  )
}

export function VisaoGlobalBand({ className = "" }: { className?: string }) {
  const [data, setData] = useState<VisaoGlobal | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const j = await apiPyGet<VisaoGlobal>("/visao-global")
        if (alive) { setData(j); setFailed(false) }
      } catch {
        if (alive) setFailed(true)
      } finally {
        if (alive) setLoading(false)
      }
    }
    load()
    const id = setInterval(load, 5 * 60 * 1000) // auto-refresh 5min
    return () => { alive = false; clearInterval(id) }
  }, [])

  // Erro → some (não quebra o Hub).
  if (failed && !data) return null

  return (
    <section className={className}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">Metas por janela</h2>
        <span className="text-[10.5px] text-zinc-700">Faturamento Global · realizado vs meta</span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {loading || !data ? <Skeleton /> : ORDER.map((k) => <Card key={k} jk={k} j={data.janelas[k]} />)}
      </div>
    </section>
  )
}
