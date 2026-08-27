"use client"

import type { ReportType, ReportScope, PeriodItem } from "./types"

interface Props {
  type: ReportType
  setType: (t: ReportType) => void
  scope: ReportScope
  setScope: (s: ReportScope) => void
  selectedId: string
  setSelectedId: (id: string) => void
  weeks: PeriodItem[]
  months: PeriodItem[]
}

export function PeriodSidebar({ type, setType, scope, setScope, selectedId, setSelectedId, weeks, months }: Props) {
  const list = type === "Semanal" ? weeks : months
  const stColor: Record<string, string> = { rascunho: "#a5b4fc", enviado: "#34d399" }

  return (
    <aside
      className="flex h-full w-[210px] shrink-0 flex-col overflow-y-auto border-r border-white/[0.07] p-2.5"
      style={{ background: "rgba(255,255,255,.008)" }}
    >
      {/* Tipo: Semanal | Mensal */}
      <div
        className="mb-2.5 flex gap-1 rounded-xl border border-white/[0.07] p-0.5"
        style={{ background: "rgba(255,255,255,.04)" }}
      >
        {(["Semanal", "Mensal"] as ReportType[]).map((t) => (
          <button
            key={t}
            onClick={() => {
              setType(t)
              setSelectedId(t === "Semanal" ? (weeks[0]?.id ?? "") : (months[0]?.id ?? ""))
            }}
            className="flex-1 rounded-[10px] py-1.5 text-[12.5px] font-semibold transition-all"
            style={{
              color: type === t ? "#fafafa" : "#71717a",
              background: type === t ? "rgba(255,255,255,.08)" : "transparent",
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Scope: Global | Comercial */}
      <div
        className="mb-3.5 flex gap-1 rounded-xl border border-white/[0.07] p-0.5"
        style={{ background: "rgba(255,255,255,.04)" }}
      >
        {(["Global", "Comercial"] as ReportScope[]).map((sc) => (
          <button
            key={sc}
            onClick={() => setScope(sc)}
            className="flex-1 rounded-[10px] py-1.5 text-[12px] font-semibold transition-all"
            style={{
              color: scope === sc ? "#fafafa" : "#71717a",
              background: scope === sc ? "rgba(255,255,255,.08)" : "transparent",
            }}
          >
            {sc}
          </button>
        ))}
      </div>

      <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Períodos</p>

      {list.map((p) => {
        const active = selectedId === p.id
        return (
          <button
            key={p.id}
            onClick={() => setSelectedId(p.id)}
            className="mb-1 w-full rounded-[9px] border p-2.5 text-left transition-all"
            style={{
              border: active ? "1px solid rgba(99,102,241,.3)" : "1px solid transparent",
              background: active ? "rgba(99,102,241,.1)" : "transparent",
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-zinc-300">{p.label}</span>
              <span
                className="text-[9px] font-bold uppercase tracking-[0.12em]"
                style={{ color: stColor[p.status] }}
              >
                {p.status}
              </span>
            </div>
            <div className="mt-0.5 text-[10.5px] text-zinc-500">{p.range}</div>
          </button>
        )
      })}
    </aside>
  )
}
