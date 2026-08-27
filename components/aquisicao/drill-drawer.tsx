"use client"

/**
 * DrillDrawer — exibe as operações atômicas de um bucket clicado no
 * TemporalChart. Sidebar lateral (Sheet) com:
 *  - Resumo: qtd + montante + receita
 *  - Top closers + Top produtos (no bucket)
 *  - Tabela de operações (até 100 linhas, ordenadas por montante desc)
 *
 * Spec §12.1 — drill-down ao grão de fato, nunca colapsado.
 */

import { useState } from "react"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useTemporalDrill } from "@/hooks/use-temporal-drill"
import type { Grao } from "@/hooks/use-temporal-series"
import { CATEGORIA, CATEGORIA_LABEL, NATUREZA, NATUREZA_LABEL, type Categoria, type Natureza } from "@/lib/types/categoria"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

function fmtBRL(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
}
function fmtBRLcompact(v: number): string {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${v.toFixed(0)}`
}

const CATEGORIA_DOT: Record<string, string> = {
  Aquisicao: "bg-emerald-500",
  Ascensao: "bg-amber-500",
  Renovacao: "bg-sky-500",
  Outros: "bg-zinc-500",
}

/**
 * Modos de drill:
 *  - bucket-mode:  passa `grao` + `bucket` (vindo do TemporalChart)
 *  - window-mode:  passa `inicio` + `fim` (vindo de CategoriaCard / cards)
 */
interface Props {
  open: boolean
  onClose: () => void
  /** Modo bucket */
  grao?: Grao
  bucket?: string | null
  /** Modo janela direta */
  inicio?: string | null
  fim?: string | null
  /** Label visível no header (override do bucket) */
  label?: string
  /** Categoria inicial (pode ser trocada via chips dentro do drawer) */
  initialCategoria?: Categoria | null
  /** Natureza inicial (alternativa a categoria — exclusivos no UX). */
  initialNatureza?: Natureza | null
}

export function DrillDrawer({
  open,
  onClose,
  grao,
  bucket,
  inicio,
  fim,
  label,
  initialCategoria,
  initialNatureza,
}: Props) {
  const [categoria, setCategoria] = useState<Categoria | null>(initialCategoria ?? null)
  const [natureza, setNatureza] = useState<Natureza | null>(initialNatureza ?? null)
  // Sub-filtros aplicados clicando no ranking. Não vêm como prop inicial —
  // só nascem de interação dentro do drawer.
  const [closer, setCloser] = useState<string | null>(null)
  const [produto, setProduto] = useState<string | null>(null)

  // Reset quando reabre com filtros iniciais diferentes (também limpa closer/produto)
  const stableKey = `${initialCategoria ?? ""}|${initialNatureza ?? ""}|${bucket ?? ""}|${inicio ?? ""}|${fim ?? ""}`
  const [lastKey, setLastKey] = useState(stableKey)
  if (stableKey !== lastKey) {
    setLastKey(stableKey)
    setCategoria(initialCategoria ?? null)
    setNatureza(initialNatureza ?? null)
    setCloser(null)
    setProduto(null)
  }

  // Chips: categoria e natureza são mutuamente exclusivos no UX —
  // selecionar uma reseta a outra.
  function selectCategoria(c: Categoria | null) {
    setCategoria(c)
    if (c) setNatureza(null)
  }
  function selectNatureza(n: Natureza | null) {
    setNatureza(n)
    if (n) setCategoria(null)
  }

  const { data, loading, error } = useTemporalDrill({
    grao,
    bucket: bucket ?? null,
    inicio: inicio ?? null,
    fim: fim ?? null,
    categoria,
    natureza,
    closer,
    produto,
    limit: 100,
    enabled: open && (!!bucket || !!(inicio && fim)),
  })

  function handleExportCSV() {
    if (!data || data.operacoes.length === 0) return
    const headers = ["Data", "Categoria", "Natureza", "Produto", "Closer", "Tipo Venda", "Montante", "Receita"]
    const rows = data.operacoes.map((op) => [
      op.data ?? "",
      op.categoria,
      op.natureza,
      op.produto,
      op.closer,
      op.tipo_venda,
      op.montante.toFixed(2),
      op.receita.toFixed(2),
    ])
    // CSV com BOM pra Excel renderizar acentos corretamente
    const csv =
      "﻿" +
      [headers, ...rows]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
        .join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    const window_label = data.janela.inicio + "_" + data.janela.fim
    const parts: string[] = []
    if (categoria) parts.push(categoria)
    if (natureza) parts.push(natureza)
    if (closer) parts.push(closer.replace(/\s+/g, "-"))
    if (produto) parts.push(produto.replace(/\s+/g, "-"))
    const filter_suffix = parts.length ? `_${parts.join("_")}` : ""
    a.download = `drill_${window_label}${filter_suffix}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const headerLabel = label ?? bucket ?? (inicio && fim ? `${inicio} → ${fim}` : "Drill-down")

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl lg:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="text-[14px]">Drill-down · {headerLabel}</SheetTitle>
          <SheetDescription className="text-[11.5px]">
            {data?.janela
              ? `${data.janela.inicio} → ${data.janela.fim}`
              : "Carregando…"}
            {categoria && (
              <span className="ml-1">
                · categoria{" "}
                <span className="font-mono text-foreground/85">
                  {CATEGORIA_LABEL[categoria]}
                </span>
              </span>
            )}
            {natureza && (
              <span className="ml-1">
                · natureza{" "}
                <span className="font-mono text-foreground/85">
                  {NATUREZA_LABEL[natureza]}
                </span>
              </span>
            )}
          </SheetDescription>

          {/* Chips de Natureza (Novo × Recorrente) */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span className="mr-1 self-center text-[9.5px] uppercase tracking-wider text-muted-foreground/70">
              Natureza:
            </span>
            <CategoriaChip
              active={natureza === null && categoria === null}
              onClick={() => {
                setNatureza(null)
                setCategoria(null)
              }}
              color="#a1a1aa"
            >
              Todas
            </CategoriaChip>
            <CategoriaChip
              active={natureza === NATUREZA.NOVO}
              onClick={() => selectNatureza(NATUREZA.NOVO)}
              color="#10b981"
            >
              Novo
            </CategoriaChip>
            <CategoriaChip
              active={natureza === NATUREZA.RECORRENTE}
              onClick={() => selectNatureza(NATUREZA.RECORRENTE)}
              color="#0ea5e9"
            >
              Recorrente
            </CategoriaChip>
          </div>

          {/* Chips de Categoria — substituem natureza quando uma é selecionada */}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span className="mr-1 self-center text-[9.5px] uppercase tracking-wider text-muted-foreground/70">
              Categoria:
            </span>
            <CategoriaChip
              active={categoria === CATEGORIA.AQUISICAO}
              onClick={() => selectCategoria(CATEGORIA.AQUISICAO)}
              color="#10b981"
            >
              Aquisição
            </CategoriaChip>
            <CategoriaChip
              active={categoria === CATEGORIA.ASCENSAO}
              onClick={() => selectCategoria(CATEGORIA.ASCENSAO)}
              color="#f59e0b"
            >
              Ascensão
            </CategoriaChip>
            <CategoriaChip
              active={categoria === CATEGORIA.RENOVACAO}
              onClick={() => selectCategoria(CATEGORIA.RENOVACAO)}
              color="#0ea5e9"
            >
              Renovação
            </CategoriaChip>
          </div>

          {/* Pills de filtro ativo (closer/produto) — vêm de clicks no ranking */}
          {(closer || produto) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="mr-1 self-center text-[9.5px] uppercase tracking-wider text-muted-foreground/70">
                Filtros:
              </span>
              {closer && (
                <FilterPill onRemove={() => setCloser(null)} color="#c8a96e">
                  closer · {closer}
                </FilterPill>
              )}
              {produto && (
                <FilterPill onRemove={() => setProduto(null)} color="#0ea5e9">
                  produto · {produto}
                </FilterPill>
              )}
            </div>
          )}

          {/* Toolbar: Export CSV */}
          {data && data.operacoes.length > 0 && (
            <div className="mt-3 flex justify-end">
              <Button
                size="sm"
                variant="outline"
                onClick={handleExportCSV}
                className="h-7 rounded-full px-3 text-[11px]"
              >
                <Download className="size-3" />
                Exportar CSV ({data.operacoes.length})
              </Button>
            </div>
          )}
        </SheetHeader>

        <div className="space-y-5 px-4 pb-8">
          {error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/[0.06] px-3 py-2 text-[11.5px] text-rose-300">
              {error}
            </div>
          )}

          {loading && !data && (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-muted/40" />
              ))}
            </div>
          )}

          {data && (
            <>
              {/* Resumo */}
              <section className="grid grid-cols-3 gap-2">
                <Stat label="Operações" value={String(data.resumo.qtd)} />
                <Stat label="Faturamento" value={fmtBRLcompact(data.resumo.montante)} />
                <Stat label="Receita" value={fmtBRLcompact(data.resumo.receita)} />
              </section>

              {/* Top closers + produtos — click pra filtrar */}
              <section className="grid gap-3 sm:grid-cols-2">
                <RankingBox
                  title="Top closers"
                  rows={data.by_closer.map((r) => ({
                    label: r.closer,
                    qtd: r.qtd,
                    montante: r.montante,
                  }))}
                  onSelect={(label) => {
                    setCloser((current) => (current === label ? null : label))
                  }}
                  activeLabel={closer}
                  hint="click pra filtrar"
                />
                <RankingBox
                  title="Top produtos"
                  rows={data.by_produto.map((r) => ({
                    label: r.produto,
                    qtd: r.qtd,
                    montante: r.montante,
                  }))}
                  onSelect={(label) => {
                    setProduto((current) => (current === label ? null : label))
                  }}
                  activeLabel={produto}
                  hint="click pra filtrar"
                />
              </section>

              {/* Operações */}
              <section>
                <h3 className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
                  <span>Operações ({data.operacoes.length})</span>
                  {data.truncated && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300 ring-1 ring-amber-500/30">
                      mostrando top {data.limit}
                    </span>
                  )}
                </h3>
                {data.operacoes.length === 0 ? (
                  <p className="text-[11.5px] text-muted-foreground/70">
                    Sem operações no período.
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-border/60">
                    <table className="w-full text-[11.5px]">
                      <thead className="bg-muted/40 text-[9.5px] uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-2.5 py-1.5 text-left">Data</th>
                          <th className="px-2.5 py-1.5 text-left">Cat</th>
                          <th className="px-2.5 py-1.5 text-left">Produto · Closer</th>
                          <th className="px-2.5 py-1.5 text-right">Montante</th>
                          <th className="px-2.5 py-1.5 text-right">Receita</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.operacoes.map((op, i) => (
                          <tr
                            key={i}
                            className="border-b border-border/30 last:border-0 hover:bg-muted/30"
                          >
                            <td className="px-2.5 py-1.5 font-mono text-muted-foreground tabular-nums">
                              {op.data?.slice(5) /* MM-DD */}
                            </td>
                            <td className="px-2.5 py-1.5">
                              <span
                                className={cn(
                                  "inline-block size-2 rounded-sm",
                                  CATEGORIA_DOT[op.categoria] ?? "bg-zinc-500"
                                )}
                                title={op.categoria}
                              />
                            </td>
                            <td className="px-2.5 py-1.5">
                              <div className="font-medium text-foreground/90">{op.produto}</div>
                              <div className="text-[10px] text-muted-foreground">{op.closer}</div>
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                              {fmtBRLcompact(op.montante)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                              {op.receita > 0 ? fmtBRLcompact(op.receita) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function CategoriaChip({
  active,
  color,
  onClick,
  children,
}: {
  active: boolean
  color: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-2.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider transition ring-1",
        active
          ? "text-background"
          : "bg-transparent text-muted-foreground ring-border/60 hover:text-foreground"
      )}
      style={
        active
          ? { background: color, boxShadow: `inset 0 0 0 1px ${color}` }
          : undefined
      }
    >
      {children}
    </button>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/40 bg-card/40 px-3 py-2.5">
      <div className="text-[9.5px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[14.5px] font-bold tabular-nums">{value}</div>
    </div>
  )
}

function RankingBox({
  title,
  rows,
  onSelect,
  activeLabel,
  hint,
}: {
  title: string
  rows: Array<{ label: string; qtd: number; montante: number }>
  onSelect?: (label: string) => void
  activeLabel?: string | null
  hint?: string
}) {
  if (rows.length === 0) return null
  const max = Math.max(...rows.map((r) => r.montante), 1)
  const clickable = !!onSelect
  return (
    <div className="rounded-xl border border-border/40 bg-card/30 p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h4 className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
          {title}
        </h4>
        {clickable && hint && (
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground/50">
            {hint}
          </span>
        )}
      </div>
      <ul className="space-y-1.5">
        {rows.slice(0, 6).map((r) => {
          const pct = (r.montante / max) * 100
          const isActive = activeLabel === r.label
          const Item = (
            <>
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span
                  className={cn(
                    "truncate font-medium",
                    isActive ? "text-foreground" : "text-foreground/85"
                  )}
                >
                  {r.label}
                </span>
                <span className="font-mono tabular-nums">{fmtBRLcompact(r.montante)}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <div className="h-0.5 flex-1 rounded-full bg-zinc-800/40">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      isActive ? "bg-amber-400" : "bg-amber-500/60"
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-[9.5px] tabular-nums text-muted-foreground/70">
                  {r.qtd}v
                </span>
              </div>
            </>
          )
          return (
            <li key={r.label}>
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onSelect!(r.label)}
                  className={cn(
                    "w-full rounded-md px-2 py-1 text-left transition",
                    isActive
                      ? "bg-amber-500/[0.08] ring-1 ring-amber-500/30"
                      : "hover:bg-foreground/[0.04]"
                  )}
                >
                  {Item}
                </button>
              ) : (
                <div className="px-2 py-1">{Item}</div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function FilterPill({
  children,
  color,
  onRemove,
}: {
  children: React.ReactNode
  color: string
  onRemove: () => void
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1"
      style={{
        background: `${color}18`,
        color,
        boxShadow: `inset 0 0 0 1px ${color}33`,
      }}
    >
      {children}
      <button
        type="button"
        onClick={onRemove}
        className="ml-0.5 rounded-full px-1 leading-none transition hover:bg-foreground/10"
        aria-label="Remover filtro"
      >
        ×
      </button>
    </span>
  )
}
