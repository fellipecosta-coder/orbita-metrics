"use client"

/**
 * PeriodPicker — seletor de período unificado para todas as páginas.
 *
 * Substitui os seletores ad-hoc de cada página (select nativo, PeriodSelector
 * do Comercial, etc.) por um único componente coerente com o design system.
 *
 * Grupos:
 *   Diário   → Hoje · Ontem
 *   Semanal  → Esta semana · Semana passada · Últimos 7 dias
 *   Mensal   → Mês até hoje · Mês passado · Últimos 30 dias
 *   Trimestral → Trimestre · Trim. passado
 *   Anual    → Ano até hoje
 *   Custom   → picker de datas (futuro)
 */

import { ChevronDown, Clock } from "lucide-react"
import { useState, useRef, useEffect } from "react"
import type { PeriodKey } from "@/lib/metrics/types"

interface PeriodOption {
  key: PeriodKey
  label: string
  short: string
  group: string
}

export const PERIOD_OPTIONS: PeriodOption[] = [
  // Diário
  { key: "today",       label: "Hoje",             short: "Hoje",  group: "Diário" },
  { key: "yesterday",   label: "Ontem",            short: "Ontem", group: "Diário" },
  // Semanal
  { key: "this_week",   label: "Esta semana",       short: "Esta sem.", group: "Semanal" },
  { key: "last_week",   label: "Semana passada",    short: "Sem. ant.", group: "Semanal" },
  { key: "last_7_days", label: "Últimos 7 dias",    short: "7d",   group: "Semanal" },
  // Mensal
  { key: "this_month",  label: "Mês até hoje",      short: "MTD",  group: "Mensal" },
  { key: "last_month",  label: "Mês passado",       short: "Mês ant.", group: "Mensal" },
  { key: "last_30_days",label: "Últimos 30 dias",   short: "30d",  group: "Mensal" },
  // Trimestral
  { key: "this_quarter",label: "Trimestre atual",   short: "Trim.", group: "Trimestral" },
  { key: "last_quarter",label: "Trim. passado",     short: "Trim. ant.", group: "Trimestral" },
  // Anual
  { key: "ytd",         label: "Ano até hoje",      short: "YTD",  group: "Anual" },
]

const GROUPS = ["Diário", "Semanal", "Mensal", "Trimestral", "Anual"] as const

interface Props {
  value: PeriodKey
  onChange: (key: PeriodKey) => void
  /** Restringe às opções listadas — omitir = todas */
  allow?: PeriodKey[]
  /** Label descritivo exibido quando não há opção ativa */
  placeholder?: string
  className?: string
}

export function PeriodPicker({ value, onChange, allow, placeholder = "Período", className = "" }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener("mousedown", handleClick)
    return () => document.removeEventListener("mousedown", handleClick)
  }, [open])

  const opts = allow ? PERIOD_OPTIONS.filter((o) => allow.includes(o.key)) : PERIOD_OPTIONS
  const active = opts.find((o) => o.key === value)

  // Agrupar por grupo
  const grouped = GROUPS.map((g) => ({
    group: g,
    items: opts.filter((o) => o.group === g),
  })).filter((g) => g.items.length > 0)

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-white/[0.07] bg-white/[0.02] px-3 py-1.5 text-[12.5px] font-semibold text-zinc-300 transition-all hover:border-white/[0.14] hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
      >
        <Clock className="h-3.5 w-3.5 text-zinc-500" />
        {active?.label ?? placeholder}
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className="absolute right-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-2xl border border-white/[0.08] py-1 shadow-[0_16px_40px_-8px_rgba(0,0,0,0.7)]"
          style={{ background: "#0d0d12", backdropFilter: "blur(16px)" }}
        >
          {grouped.map(({ group, items }, gi) => (
            <div key={group}>
              {/* Group header */}
              <div className="px-3 pb-1 pt-2.5 text-[9.5px] font-bold uppercase tracking-[0.18em] text-zinc-600">
                {group}
              </div>
              {items.map((opt) => {
                const isActive = opt.key === value
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => { onChange(opt.key); setOpen(false) }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-[13px] transition-colors ${
                      isActive
                        ? "bg-indigo-500/15 text-indigo-300"
                        : "text-zinc-300 hover:bg-white/[0.05] hover:text-zinc-100"
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-[10px] text-zinc-600">{opt.short}</span>
                  </button>
                )
              })}
              {/* Separador entre grupos */}
              {gi < grouped.length - 1 && (
                <div className="mx-3 mt-1.5 border-t border-white/[0.05]" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Formata um PeriodKey como label curto para breadcrumbs/headers */
export function periodLabel(key: PeriodKey): string {
  return PERIOD_OPTIONS.find((o) => o.key === key)?.label ?? key
}

/** Grupos de períodos mais comuns para diferentes contextos */
export const PERIOD_PRESETS = {
  /** Aquisição, Hub, Marketing — foco em tendências */
  analytics: ["today", "last_7_days", "this_month", "last_month", "last_30_days", "this_quarter", "ytd"] as PeriodKey[],
  /** Comercial — foco em ritmo semanal */
  comercial: ["today", "this_week", "last_week", "this_month", "last_month", "this_quarter"] as PeriodKey[],
  /** Reports — semanal e mensal */
  reports: ["this_week", "last_week", "this_month", "last_month", "this_quarter", "last_quarter"] as PeriodKey[],
  /** Todos */
  all: PERIOD_OPTIONS.map((o) => o.key) as PeriodKey[],
}
