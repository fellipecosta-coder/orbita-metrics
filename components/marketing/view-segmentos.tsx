// Aba Segmentos — o protótipo trazia "Personas" (arquétipos de audiência com
// LTV/CAC), mas o app não tem dado de persona/demografia. Substituímos pela
// segmentação real que existe: produtos vendidos no período (qtd, ticket,
// montante, share). Mesma pegada de cards + ranking do protótipo, dado real.

import { Card, SL, Rail, fmtBRL, fmtBRLcompact, fmtNum, fmtPct, type MarketingData } from "./shared"

const PALETTE = ["#a5b4fc", "#c084fc", "#34d399", "#fbbf24", "#22d3ee", "#f87171", "#60a5fa", "#f472b6"]

export function ViewSegmentos({ data }: { data: MarketingData }) {
  const segments = data.segments ?? []
  const maxMont = Math.max(...segments.map((s) => s.montante), 1)
  const totalMont = segments.reduce((a, s) => a + s.montante, 0)
  const totalQtd = segments.reduce((a, s) => a + s.qtd, 0)

  if (segments.length === 0) {
    return (
      <Card className="p-10">
        <p className="text-center text-[12px] text-zinc-500">Sem vendas por produto no período.</p>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card className="py-3.5">
        <div className="flex flex-wrap divide-x divide-white/[0.07]">
          <Summary label="Produtos com venda" value={String(segments.length)} sub="no período" />
          <Summary label="Vendas totais" value={fmtNum(totalQtd)} sub="todos os produtos" />
          <Summary label="Montante total" value={fmtBRLcompact(totalMont)} sub="nova receita" color="text-emerald-400" />
          <Summary
            label="Ticket médio geral"
            value={totalQtd > 0 ? fmtBRL(totalMont / totalQtd) : "—"}
            sub="montante / venda"
          />
        </div>
      </Card>

      {/* Cards de segmento */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {segments.map((s, i) => {
          const color = PALETTE[i % PALETTE.length]
          return (
            <Card key={s.produto} className="p-5" style={{ borderTop: `2px solid ${color}44` }}>
              <div className="mb-3 flex items-start justify-between gap-2">
                <div className="text-[14px] font-bold leading-tight text-zinc-100">{s.produto}</div>
                <span className="shrink-0 font-mono text-[10px] text-zinc-500">{fmtPct(s.share, 0)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 border-t border-white/[0.045] pt-3">
                <Mini label="Vendas" value={fmtNum(s.qtd)} />
                <Mini label="Ticket" value={s.ticket !== null ? fmtBRLcompact(s.ticket) : "—"} />
                <Mini label="Montante" value={fmtBRLcompact(s.montante)} />
              </div>
              <div className="mt-3">
                <Rail pct={(s.montante / maxMont) * 100} color={color} h={5} />
              </div>
            </Card>
          )
        })}
      </div>

      {/* Ranking por montante */}
      <Card className="p-5">
        <SL className="mb-4">Montante por produto</SL>
        <div className="space-y-3">
          {segments.map((s, i) => {
            const color = PALETTE[i % PALETTE.length]
            return (
              <div key={s.produto} className="flex items-center gap-3">
                <span className="w-44 shrink-0 truncate text-[12.5px] text-zinc-300">{s.produto}</span>
                <div className="flex-1">
                  <Rail pct={(s.montante / maxMont) * 100} color={color} h={6} />
                </div>
                <span className="w-20 text-right text-[12.5px] font-bold tabular-nums" style={{ color }}>
                  {fmtBRLcompact(s.montante)}
                </span>
                <span className="w-14 text-right font-mono text-[11px] text-zinc-500">{fmtNum(s.qtd)}v</span>
              </div>
            )
          })}
        </div>
      </Card>
      <p className="text-[10.5px] text-zinc-600">
        O protótipo trazia personas de audiência (LTV/CAC por arquétipo). Como não há dado de persona/demografia
        nas vendas, esta aba usa a segmentação real disponível: produtos vendidos no período.
      </p>
    </div>
  )
}

function Summary({ label, value, sub, color = "text-zinc-100" }: { label: string; value: string; sub: string; color?: string }) {
  return (
    <div className="min-w-[150px] flex-1 px-5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{label}</div>
      <div className={`mt-1.5 text-[17px] font-bold tabular-nums ${color}`}>{value}</div>
      <div className="mt-0.5 text-[10.5px] text-zinc-500">{sub}</div>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center">
      <div className="text-[13px] font-bold tabular-nums text-zinc-100">{value}</div>
      <div className="mt-0.5 text-[9px] text-zinc-600">{label}</div>
    </div>
  )
}
