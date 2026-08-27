"use client"

// Eventos · FC09 + Mansão — porte pixel-perfect do design "Órbita Metrics - Modelos v1"
// (model-eventos.jsx), 2 abas: Resumo + Closers. Dados reais auditados (maio/26).
// Fonte: lib/eventos/maio-2026.ts (snapshot; trocar por endpoint quando houver feed live).

import { useState } from "react"
import { EVENTOS_MAIO_2026 as D, type EventoCloser } from "@/lib/eventos/maio-2026"
import { SourceBadge } from "@/components/ui/source-badge"

const AMB = "#f59e0b", AMB2 = "#fbbf24", IND = "#6366f1", INDL = "#a5b4fc", CYN = "#22d3ee", GRN = "#22c55e", ZNC = "#71717a"
const TIPO_COR: Record<string, string> = {
  "Nova venda": IND,
  "Ascensão AURORA": AMB,
  "Renovação AURORA": GRN,
  "Renovação": CYN,
  "2ª Cadeira": ZNC,
}

function fmtK(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${Math.round(v / 1000)}k`
  return `R$ ${Math.round(v)}`
}
function initials(nome: string): string {
  return nome.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
}
function prod(name: string) {
  return D.por_produto.find((p) => p.produto === name)
}

function Card({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`rounded-2xl border border-white/[0.07] bg-white/[0.02] ${className}`} style={style}>
      {children}
    </div>
  )
}

function ValBar({ v, max, color }: { v: number; max: number; color: string }) {
  const pct = Math.min((v / max) * 100, 100)
  return (
    <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

// ───────────────────────── Resumo ─────────────────────────
function Resumo() {
  const atm = prod("Aurora"), pda = prod("PDA Pro"), starter = prod("PDA Starter")
  const outros = D.total - (atm?.valor ?? 0) - (pda?.valor ?? 0) - (starter?.valor ?? 0)
  const mix = [
    { l: "Aurora", v: atm?.valor ?? 0, c: AMB },
    { l: "PDA Pro", v: pda?.valor ?? 0, c: IND },
    { l: "PDA Starter", v: starter?.valor ?? 0, c: CYN },
    { l: "Outros", v: outros, c: ZNC },
  ]
  const maxContrato = D.top_contratos[0]?.valor ?? 1

  return (
    <div className="flex flex-col gap-4">
      {/* Hero + Mix */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {/* main number */}
        <Card className="flex flex-col justify-between p-7">
          <div>
            <div className="mb-3.5 text-[9.5px] font-bold uppercase tracking-[0.2em]" style={{ color: AMB }}>
              Receita Total · {D.evento}
            </div>
            <div
              className="text-[56px] font-extrabold leading-[0.88] tracking-[-0.04em] tabular-nums"
              style={{ background: `linear-gradient(135deg,${AMB2} 0%,${AMB} 60%)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}
            >
              {fmtK(D.total)}
            </div>
            <div className="mt-2.5 text-[12px] text-zinc-500">{D.periodo} · dados auditados</div>
          </div>
          <div className="mt-6 flex gap-6 border-t border-white/[0.07] pt-4">
            {[
              [String(D.clientes), "clientes"],
              [fmtK(D.ticket_medio), "ticket médio"],
              [String(D.n_closers), "closers"],
            ].map(([v, l]) => (
              <div key={l}>
                <div className="text-[18px] font-extrabold tabular-nums text-zinc-200">{v}</div>
                <div className="mt-0.5 text-[9.5px] text-zinc-500">{l}</div>
              </div>
            ))}
          </div>
        </Card>

        {/* mix */}
        <Card className="p-6">
          <div className="mb-4 text-[9.5px] font-bold uppercase tracking-[0.18em] text-zinc-500">Mix por segmento</div>
          <div className="mb-3.5 flex h-[52px] gap-0.5 overflow-hidden rounded-[10px]">
            {mix.map((s) => {
              const w = (s.v / D.total) * 100
              return (
                <div key={s.l} className="flex items-center justify-center" style={{ width: `${w}%`, minWidth: w > 5 ? 40 : 0, background: s.c }}>
                  {w > 8 && <span className="text-[10px] font-extrabold tabular-nums" style={{ color: "rgba(0,0,0,0.7)" }}>{Math.round(w)}%</span>}
                </div>
              )
            })}
          </div>
          <div className="flex flex-col gap-[7px]">
            {D.por_tipo.map((t) => {
              const c = TIPO_COR[t.tipo] ?? ZNC
              return (
                <div key={t.tipo} className="flex items-center gap-2.5">
                  <span className="h-[7px] w-[7px] shrink-0 rounded-sm" style={{ background: c }} />
                  <span className="flex-1 text-[11px] text-zinc-400">{t.tipo}</span>
                  <span className="min-w-[50px] text-right text-[11px] font-bold tabular-nums text-zinc-300">{fmtK(t.valor)}</span>
                  <span className="w-[30px] text-right text-[10px] font-semibold tabular-nums" style={{ color: c }}>{Math.round((t.valor / D.total) * 100)}%</span>
                </div>
              )
            })}
          </div>
        </Card>
      </div>

      {/* Dois segmentos principais */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {/* Aurora */}
        <div
          className="overflow-hidden rounded-2xl px-6 py-5"
          style={{ background: "linear-gradient(135deg,rgba(245,158,11,0.12) 0%,rgba(245,158,11,0.04) 100%)", border: "1px solid rgba(245,158,11,0.25)" }}
        >
          <div className="mb-2 text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: AMB }}>✦ Aurora · Premium</div>
          <div className="text-[34px] font-extrabold tracking-[-0.03em] tabular-nums" style={{ color: AMB }}>{fmtK(atm?.valor ?? 0)}</div>
          <div className="mt-1 text-[11px]" style={{ color: "rgba(245,158,11,0.6)" }}>{Math.round(((atm?.valor ?? 0) / D.total) * 100)}% do total do evento</div>
          <div className="mt-4 grid grid-cols-4 gap-2 border-t pt-3.5" style={{ borderColor: "rgba(245,158,11,0.15)" }}>
            {[[String(atm?.n ?? 0), "clientes"], [fmtK(atm?.ticket ?? 0), "ticket médio"], ["30", "ascensões"], ["4", "renovações"]].map(([v, l]) => (
              <div key={l} className="text-center">
                <div className="text-[15px] font-extrabold tabular-nums" style={{ color: AMB2 }}>{v}</div>
                <div className="mt-0.5 text-[9px] leading-tight" style={{ color: "rgba(245,158,11,0.5)" }}>{l}</div>
              </div>
            ))}
          </div>
        </div>
        {/* PDA Pro */}
        <div className="overflow-hidden rounded-2xl px-6 py-5" style={{ background: "rgba(99,102,241,0.07)", border: "1px solid rgba(99,102,241,0.2)" }}>
          <div className="mb-2 text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: IND }}>PDA Pro · Volume</div>
          <div className="text-[34px] font-extrabold tracking-[-0.03em] tabular-nums" style={{ color: INDL }}>{fmtK(pda?.valor ?? 0)}</div>
          <div className="mt-1 text-[11px]" style={{ color: "rgba(99,102,241,0.5)" }}>{Math.round(((pda?.valor ?? 0) / D.total) * 100)}% do total do evento</div>
          <div className="mt-4 grid grid-cols-4 gap-2 border-t pt-3.5" style={{ borderColor: "rgba(99,102,241,0.15)" }}>
            {[[String(pda?.n ?? 0), "clientes"], [fmtK(pda?.ticket ?? 0), "ticket médio"], ["115", "novas"], ["9", "renovações"]].map(([v, l]) => (
              <div key={l} className="text-center">
                <div className="text-[15px] font-extrabold tabular-nums" style={{ color: INDL }}>{v}</div>
                <div className="mt-0.5 text-[9px] leading-tight" style={{ color: "rgba(99,102,241,0.5)" }}>{l}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top 20 contratos */}
      <Card className="overflow-hidden">
        <div className="flex items-baseline justify-between border-b border-white/[0.07] px-[22px] pb-3 pt-4">
          <span className="text-[13px] font-bold text-zinc-200">Top 20 maiores contratos</span>
          <span className="text-[10.5px] text-zinc-600">todos Aurora · ticket R$84k–R$108k</span>
        </div>
        <div className="py-2">
          {D.top_contratos.map((r, i) => (
            <div key={i} className="flex items-center gap-3 px-[22px] py-2 transition-colors hover:bg-white/[0.03]">
              <span className="w-[22px] shrink-0 text-[10px] tabular-nums text-zinc-600">{String(i + 1).padStart(2, "0")}</span>
              <span className="w-[180px] shrink-0 truncate text-[12.5px] font-semibold text-zinc-200">{r.cliente}</span>
              <ValBar v={r.valor} max={maxContrato} color={AMB} />
              <span className="w-[56px] shrink-0 text-right text-[13px] font-extrabold tabular-nums" style={{ color: AMB }}>{fmtK(r.valor)}</span>
              <span className="w-[120px] shrink-0 truncate text-right text-[11px] text-zinc-500">{r.closer}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// ───────────────────────── Closers ─────────────────────────
function Closers() {
  const GOLD = AMB, SLV = "#9ca3af", BRZ = "#b45309"
  const rankStyles = [
    { c: GOLD, bg: "rgba(245,158,11,0.1)", border: "rgba(245,158,11,0.25)", label: "1°", h: 110 },
    { c: SLV, bg: "rgba(156,163,175,0.08)", border: "rgba(156,163,175,0.2)", label: "2°", h: 80 },
    { c: BRZ, bg: "rgba(180,83,9,0.08)", border: "rgba(180,83,9,0.2)", label: "3°", h: 62 },
  ]
  const podiumOrder = [1, 0, 2] // prata, ouro, bronze
  const maxV = D.closers[0]?.valor ?? 1
  const rankColor = (i: number) => (i === 0 ? GOLD : i === 1 ? SLV : i === 2 ? BRZ : "#71717a")

  return (
    <div className="flex flex-col gap-4">
      {/* pódio */}
      <Card className="p-8">
        <div className="mb-5 text-[9.5px] font-bold uppercase tracking-[0.18em] text-zinc-500">Pódio do evento</div>
        <div className="mx-auto grid max-w-[560px] grid-cols-3 items-end gap-2" style={{ gridTemplateColumns: "1fr 1.2fr 1fr" }}>
          {podiumOrder.map((idx) => {
            const c: EventoCloser | undefined = D.closers[idx]
            const rs = rankStyles[idx]
            if (!c) return <div key={idx} />
            return (
              <div key={idx} className="text-center">
                <div className="mb-1 text-[9px] font-bold tracking-[0.12em]" style={{ color: rs.c }}>{rs.label}</div>
                <div className="mb-2">
                  <div
                    className="mx-auto mb-1.5 grid h-9 w-9 place-items-center rounded-full text-[13px] font-bold"
                    style={{ background: rs.bg, border: `1px solid ${rs.border}`, color: rs.c }}
                  >
                    {initials(c.nome)}
                  </div>
                  <div className="text-[11.5px] font-semibold leading-tight text-zinc-300">{c.nome}</div>
                </div>
                <div
                  className="flex flex-col items-center justify-center gap-1 rounded-t-lg"
                  style={{ height: rs.h, background: rs.bg, border: `1px solid ${rs.border}` }}
                >
                  <div className="font-extrabold tabular-nums" style={{ fontSize: idx === 0 ? 18 : 14, color: rs.c }}>{fmtK(c.valor)}</div>
                  <div className="text-[9.5px] text-zinc-600">{c.vendas} vendas</div>
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      {/* todos os closers */}
      <Card className="overflow-hidden">
        <div className="flex items-baseline justify-between border-b border-white/[0.07] px-[22px] pb-2 pt-3">
          <span className="text-[13px] font-bold text-zinc-200">Todos os closers</span>
          <span className="text-[10.5px] text-zinc-600">{D.closers.length} no evento</span>
        </div>
        <div className="py-2">
          {D.closers.map((c, i) => (
            <div key={c.nome} className="flex items-center gap-3 px-[22px] py-[9px] transition-colors hover:bg-white/[0.03]">
              <span className="w-[22px] shrink-0 text-[10px] tabular-nums" style={{ color: rankColor(i), fontWeight: i < 3 ? 700 : 400 }}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span
                className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[10px] font-semibold text-zinc-300"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)" }}
              >
                {initials(c.nome)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-zinc-200">{c.nome}</span>
              <ValBar v={c.valor} max={maxV} color={i === 0 ? AMB : IND} />
              <span className="w-[56px] shrink-0 text-right text-[13px] font-bold tabular-nums" style={{ color: i === 0 ? AMB : "#d4d4d8" }}>{fmtK(c.valor)}</span>
              <span className="w-[20px] shrink-0 text-right text-[11px] tabular-nums text-zinc-500">{c.vendas}v</span>
              <span className="w-[46px] shrink-0 text-right text-[10.5px] tabular-nums text-zinc-600">{fmtK(c.ticket)}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// ───────────────────────── Page ─────────────────────────
const TABS = ["Resumo", "Closers"] as const
type Tab = (typeof TABS)[number]

export default function EventosPage() {
  const [tab, setTab] = useState<Tab>("Resumo")
  return (
    <div className="page-lit min-h-screen">
      <div aria-hidden className="page-glow" />
      <div aria-hidden className="page-grid" />
      <main className="relative z-10 mx-auto max-w-5xl px-6 py-9 sm:px-10">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-tight text-zinc-50">Eventos · {D.evento}</h1>
            <p className="mt-1 text-[13px] text-zinc-400">Receita por evento · Aurora · PDA Pro · {D.periodo}</p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/[0.06] px-3 py-1.5 text-[11px] font-medium text-amber-400">
              {D.periodo} · {D.fonte}
            </span>
            <SourceBadge source="eventos" />
          </div>
        </div>

        {/* Tab bar */}
        <div className="mt-6 mb-6 flex gap-0.5 border-b border-white/[0.07]">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="-mb-px px-[18px] pb-3 pt-[9px] text-[13px] font-semibold transition-colors"
              style={{
                color: t === tab ? "#fafafa" : "#71717a",
                borderBottom: t === tab ? `2px solid ${AMB}` : "2px solid transparent",
              }}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === "Resumo" ? <Resumo /> : <Closers />}
      </main>
    </div>
  )
}
