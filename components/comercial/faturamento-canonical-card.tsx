"use client"

/**
 * Card de Faturamento canônico — split por Categoria (Aquisição/Renovação/Ascensão)
 * e por Natureza (Novo×Recorrente).
 *
 * Consome o hook `useFaturamentoCanonical` (que chama /api/v2/faturamento).
 * Renderiza na ViewExecutive ao lado do "Mix de Produtos" — produto continua
 * sendo a lente comercial principal; categoria é a lente CFO/contábil.
 *
 * Fonte de verdade: api/_lib/categorias.py (espelhada em lib/types/categoria.ts).
 */

import { CATEGORIA, CATEGORIA_LABEL, NATUREZA, NATUREZA_LABEL } from "@/lib/types/categoria"
import { useFaturamentoCanonical } from "@/hooks/use-faturamento-canonical"
import { fmt } from "@/lib/format"

interface Props {
  /** Default mtd. Outros: this_month, this_quarter, ytd. */
  periodo?: string
  /** Diretor olhando mês passado? Passe false pra esconder o card. */
  enabled?: boolean
}

// Cores semânticas — alinhadas com glossary (decision #1):
// Aquisição = emerald (cliente novo), Ascensão = amber (upgrade),
// Renovação = sky (manutenção da base).
const CATEGORIA_FILL: Record<keyof typeof CATEGORIA, string> = {
  AQUISICAO: "#10b981",
  ASCENSAO: "#f59e0b",
  RENOVACAO: "#0ea5e9",
}

export function FaturamentoCanonicalCard({ periodo = "mtd", enabled = true }: Props) {
  const { data, loading, error } = useFaturamentoCanonical({ periodo, enabled })

  if (!enabled) return null

  if (loading || !data) {
    return (
      <div className="card-refined p-5">
        <SL>Categorias do Faturamento</SL>
        <div className="py-6 text-center text-[11px] text-zinc-500">
          {error ? `Erro: ${error}` : "Carregando…"}
        </div>
      </div>
    )
  }

  const categorias = data.categorias
  const natureza = data.natureza
  const total = data.total.montante || 1 // evita /0

  const cat_rows = categorias
    ? [
        { key: "AQUISICAO" as const, ...categorias[CATEGORIA.AQUISICAO] },
        { key: "ASCENSAO" as const, ...categorias[CATEGORIA.ASCENSAO] },
        { key: "RENOVACAO" as const, ...categorias[CATEGORIA.RENOVACAO] },
      ]
    : []

  return (
    <div className="card-refined p-5">
      <SL>Categorias do Faturamento</SL>

      {/* Corte Novo × Recorrente — topo da card */}
      {natureza && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <NaturezaPill
            label={NATUREZA_LABEL[NATUREZA.NOVO]}
            sub="Aquisição + Ascensão"
            valor={natureza[NATUREZA.NOVO].montante}
            qtd={natureza[NATUREZA.NOVO].qtd}
            total={total}
            color="#10b981"
          />
          <NaturezaPill
            label={NATUREZA_LABEL[NATUREZA.RECORRENTE]}
            sub="Renovação"
            valor={natureza[NATUREZA.RECORRENTE].montante}
            qtd={natureza[NATUREZA.RECORRENTE].qtd}
            total={total}
            color="#0ea5e9"
          />
        </div>
      )}

      {/* Stacked bar das 3 categorias + breakdown abaixo */}
      <div className="mb-3 flex h-2 overflow-hidden rounded-full bg-zinc-800/40">
        {cat_rows.map((r) => {
          const pct = (r.montante / total) * 100
          if (pct <= 0) return null
          return (
            <div
              key={r.key}
              style={{ width: `${pct}%`, background: CATEGORIA_FILL[r.key] }}
              title={`${CATEGORIA_LABEL[CATEGORIA[r.key]]}: ${pct.toFixed(1)}%`}
            />
          )
        })}
      </div>

      <div className="space-y-2.5">
        {cat_rows.map((r) => {
          const pct = (r.montante / total) * 100
          return (
            <div key={r.key}>
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-2">
                  <span
                    className="size-2 rounded-sm"
                    style={{ background: CATEGORIA_FILL[r.key] }}
                  />
                  {CATEGORIA_LABEL[CATEGORIA[r.key]]}
                </span>
                <span className="tabular-nums font-semibold">{fmt(r.montante)}</span>
              </div>
              <div className="ml-4 mt-0.5 flex items-center gap-2 text-[9.5px] tabular-nums text-zinc-600">
                <span>{r.qtd}v</span>
                <span>·</span>
                <span>{pct.toFixed(1)}%</span>
                {typeof r.delta_pct === "number" && (
                  <>
                    <span>·</span>
                    <span
                      className={
                        r.delta_pct >= 0 ? "text-emerald-400/80" : "text-rose-400/80"
                      }
                    >
                      {r.delta_pct >= 0 ? "+" : ""}
                      {(r.delta_pct * 100).toFixed(1)}% vs período anterior
                    </span>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SL({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 text-[10px] uppercase tracking-[0.18em] text-zinc-500 font-medium">
      {children}
    </p>
  )
}

function NaturezaPill({
  label,
  sub,
  valor,
  qtd,
  total,
  color,
}: {
  label: string
  sub: string
  valor: number
  qtd: number
  total: number
  color: string
}) {
  const pct = (valor / total) * 100
  return (
    <div
      className="rounded-xl px-3 py-2.5 ring-1"
      style={{
        background: `${color}10`,
        boxShadow: `inset 0 0 0 1px ${color}25`,
      }}
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color }}>
          {label}
        </span>
        <span className="font-mono text-[10.5px] tabular-nums text-zinc-500">
          {pct.toFixed(1)}%
        </span>
      </div>
      <p className="mt-0.5 text-[9px] text-zinc-600">{sub}</p>
      <p className="mt-1 text-[13px] font-semibold tabular-nums">{fmt(valor)}</p>
      <p className="text-[9.5px] tabular-nums text-zinc-500">{qtd} operações</p>
    </div>
  )
}
