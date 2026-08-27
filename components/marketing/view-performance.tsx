// Aba Performance — KPIs, série mensal pago × orgânico, origem dos leads,
// eficiência e volume por canal. Tudo com dados reais do payload /marketing.
// (No protótipo a "eficiência por canal" era ROAS; ROAS por canal não é
//  atribuível sem UTM nas vendas, então usamos CPL por canal — métrica real.)

import {
  Card,
  SL,
  Delta,
  Rail,
  fmtBRL,
  fmtBRLcompact,
  fmtPct,
  fmtNum,
  fmtMes,
  type MarketingData,
} from "./shared"

const PAGO = "#a78bfa"
const ORG = "#34d399"

export function ViewPerformance({ data }: { data: MarketingData }) {
  const k = data.kpis
  const monthly = data.monthly_leads ?? []
  const channels = (data.channels ?? []).filter((c) => c.canal !== "Outros" || (data.channels ?? []).length <= 1)
  const last = monthly[monthly.length - 1]
  const pagoLast = last?.pago ?? k.leads_pagos
  const orgLast = last ? last.organico : Math.max(k.leads_total - k.leads_pagos, 0)
  const totalLast = pagoLast + orgLast
  const cac = k.cac ?? k.cpa

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Investimento" value={fmtBRLcompact(k.spend)} delta={k.spend_delta_pct} invert accent={PAGO} />
        <Kpi label="Leads gerados" value={fmtNum(k.leads_total)} delta={k.leads_delta_pct} sub={`pagos ${fmtNum(k.leads_pagos)}`} />
        <Kpi label="CPL médio" value={k.cpl !== null ? fmtBRL(k.cpl) : "—"} sub="custo / lead pago" />
        <Kpi label="CAC" value={cac !== null && cac !== undefined ? fmtBRL(cac) : "—"} sub="custo / cliente" />
        <Kpi label="ROAS" value={k.roas !== null ? `${k.roas.toFixed(1).replace(".", ",")}x` : "—"} sub="montante / invest." accent={(k.roas ?? 0) >= 3 ? "#22c55e" : "#f59e0b"} />
        <Kpi label="MQL → venda" value={fmtPct(k.tx_venda_ag)} sub={`${k.vendas_atribuidas} vendas`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Série mensal pago × orgânico */}
        <Card className="p-5 xl:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <SL>Leads por origem · 12 meses</SL>
              <p className="mt-1 text-[11px] text-zinc-600">Volume mensal · pago × orgânico</p>
            </div>
            <div className="flex gap-3 text-[11px] text-zinc-400">
              <LegendDot color={PAGO} label="Pago" />
              <LegendDot color={ORG} label="Orgânico" />
            </div>
          </div>
          {monthly.length > 0 ? (
            <StackBars data={monthly} />
          ) : (
            <Empty>Sem série mensal no período.</Empty>
          )}
        </Card>

        {/* Origem dos leads + eficiência */}
        <div className="flex flex-col gap-4 xl:col-span-4">
          <Card className="p-5">
            <SL>Origem dos leads · mês corrente</SL>
            <div className="relative mt-3 flex flex-col items-center">
              <Donut pago={pagoLast} org={orgLast} />
              <div className="absolute top-[44px] text-center">
                <div className="text-[20px] font-extrabold tabular-nums text-zinc-100">{fmtNum(totalLast)}</div>
                <div className="text-[10px] text-zinc-500">leads</div>
              </div>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              <OriginRow color={PAGO} label="Pago" value={pagoLast} total={totalLast} />
              <OriginRow color={ORG} label="Orgânico" value={orgLast} total={totalLast} />
            </div>
          </Card>
          <Card className="px-4 py-3.5">
            <SL className="mb-2">Eficiência · pago vs orgânico</SL>
            <EfficiencyRow label="Leads pagos" v={fmtNum(k.leads_pagos)} s={`CPL ${k.cpl !== null ? fmtBRL(k.cpl) : "—"}`} c="text-zinc-200" />
            <EfficiencyRow label="Leads orgânicos" v={fmtNum(orgLast)} s={`${fmtPct(totalLast > 0 ? orgLast / totalLast : null, 0)} do mês`} c="text-emerald-400" />
            <EfficiencyRow label="ROAS" v={k.roas !== null ? `${k.roas.toFixed(1).replace(".", ",")}x` : "—"} s="montante / invest." c={(k.roas ?? 0) >= 3 ? "text-emerald-400" : "text-amber-400"} last />
          </Card>
        </div>

        {/* Eficiência por canal — CPL */}
        <Card className="p-5 xl:col-span-7">
          <div className="mb-4 flex items-baseline justify-between">
            <SL>Eficiência por canal · CPL</SL>
            <span className="text-[10.5px] text-zinc-600">tráfego pago · menor é melhor</span>
          </div>
          {channels.length > 0 ? (
            <ChannelCplBars channels={channels} />
          ) : (
            <Empty>Sem canais de tráfego pago no período.</Empty>
          )}
        </Card>

        {/* Volume de leads por canal */}
        <Card className="p-5 xl:col-span-5">
          <SL className="mb-3.5">Volume de leads · por canal</SL>
          {channels.length > 0 ? (
            <ChannelVolume channels={channels} />
          ) : (
            <Empty>Sem dados de canal.</Empty>
          )}
        </Card>
      </div>
    </div>
  )
}

// ── sub-componentes ────────────────────────────────────────────────────────
function Kpi({
  label,
  value,
  delta,
  invert,
  sub,
  accent,
}: {
  label: string
  value: string
  delta?: number | null
  invert?: boolean
  sub?: string
  accent?: string
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <SL>{label}</SL>
        {accent && <span className="h-[7px] w-[7px] rounded-sm" style={{ background: accent }} />}
      </div>
      <div className="mt-2 text-[22px] font-extrabold tracking-tight tabular-nums text-zinc-100">{value}</div>
      <div className="mt-1 flex items-center gap-2">
        {delta !== undefined && <Delta pct={delta ?? null} invert={invert} suffix="" />}
        {sub && <span className="text-[10.5px] text-zinc-500">{sub}</span>}
      </div>
    </Card>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-[9px] w-[9px] rounded-[3px]" style={{ background: color }} />
      {label}
    </span>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-10 text-center text-[11px] text-zinc-500">{children}</p>
}

function OriginRow({ color, label, value, total }: { color: string; label: string; value: number; total: number }) {
  const pct = total > 0 ? (value / total) * 100 : 0
  return (
    <div className="flex items-center gap-2 text-[12px]">
      <span className="h-[9px] w-[9px] shrink-0 rounded-[3px]" style={{ background: color }} />
      <span className="text-zinc-300">{label}</span>
      <span className="ml-auto font-bold tabular-nums text-zinc-100">{fmtNum(value)}</span>
      <span className="w-9 text-right font-mono text-zinc-500">{pct.toFixed(0)}%</span>
    </div>
  )
}

function EfficiencyRow({ label, v, s, c, last }: { label: string; v: string; s: string; c: string; last?: boolean }) {
  return (
    <div className={`py-1.5 ${last ? "" : "border-b border-white/[0.045]"}`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[11.5px] text-zinc-400">{label}</span>
        <span className={`text-[13.5px] font-bold tabular-nums ${c}`}>{v}</span>
      </div>
      <div className="mt-0.5 text-[10.5px] text-zinc-600">{s}</div>
    </div>
  )
}

function StackBars({ data }: { data: MarketingData["monthly_leads"] }) {
  const rows = data ?? []
  const max = Math.max(...rows.map((d) => d.pago + d.organico), 1) * 1.08
  const W = 760, H = 260, padL = 44, padB = 22, padT = 8, padR = 8
  const iw = W - padL - padR, ih = H - padB - padT
  const bw = (iw / rows.length) * 0.56
  const sx = (i: number) => padL + (i + 0.5) * (iw / rows.length)
  const sy = (v: number) => padT + ih - (v / max) * ih
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} className="block">
      {Array.from({ length: 5 }).map((_, i) => {
        const v = (max / 4) * i, y = sy(v)
        return (
          <g key={i}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
            <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="9.5" fill="#52525b" fontFamily="ui-monospace,monospace">
              {fmtBRLcompact(v).replace("R$ ", "")}
            </text>
          </g>
        )
      })}
      {rows.map((d, i) => {
        const yOrg = sy(d.organico)
        const yPago = sy(d.organico + d.pago)
        return (
          <g key={i}>
            <rect x={sx(i) - bw / 2} y={sy(d.organico)} width={bw} height={Math.max(0, sy(0) - yOrg)} fill={ORG} />
            <rect x={sx(i) - bw / 2} y={yPago} width={bw} height={Math.max(0, yOrg - yPago)} fill={PAGO} rx={3} />
            <text x={sx(i)} y={H - 7} textAnchor="middle" fontSize="9" fill="#52525b" fontFamily="ui-monospace,monospace">
              {fmtMes(d.mes)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function Donut({ pago, org, size = 148, thick = 22 }: { pago: number; org: number; size?: number; thick?: number }) {
  const total = pago + org || 1
  const r = size / 2 - thick / 2, cx = size / 2, cy = size / 2, C = 2 * Math.PI * r
  const items = [
    { value: pago, color: PAGO },
    { value: org, color: ORG },
  ]
  let off = 0
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <g transform={`rotate(-90 ${cx} ${cy})`}>
        {items.map((it, i) => {
          const len = (it.value / total) * C
          const el = (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={it.color}
              strokeWidth={thick}
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-off}
            />
          )
          off += len
          return el
        })}
      </g>
    </svg>
  )
}

function ChannelCplBars({ channels }: { channels: NonNullable<MarketingData["channels"]> }) {
  const withCpl = channels.filter((c) => c.cpl !== null)
  const maxCpl = Math.max(...withCpl.map((c) => c.cpl ?? 0), 1)
  return (
    <div className="space-y-3">
      {channels.map((ch) => (
        <div key={ch.canal} className="flex items-center gap-3">
          <span className="w-32 shrink-0 text-[12px] text-zinc-300">{ch.canal}</span>
          <div className="flex-1">
            <Rail pct={ch.cpl !== null ? (ch.cpl / maxCpl) * 100 : 0} className="bg-white/30" h={7} />
          </div>
          <span className="w-20 text-right text-[12.5px] font-bold tabular-nums text-zinc-200">
            {ch.cpl !== null ? fmtBRL(ch.cpl) : "—"}
          </span>
        </div>
      ))}
    </div>
  )
}

function ChannelVolume({ channels }: { channels: NonNullable<MarketingData["channels"]> }) {
  const maxLeads = Math.max(...channels.map((c) => c.leads), 1)
  return (
    <div className="space-y-3">
      {channels.map((ch, i) => (
        <div key={ch.canal}>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-[12px] text-zinc-300">{ch.canal}</span>
            <span className="font-mono text-[10.5px] text-zinc-500">
              {ch.cpl !== null ? `CPL ${fmtBRL(ch.cpl)}` : "—"} · CTR {fmtPct(ch.ctr)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <Rail pct={(ch.leads / maxLeads) * 100} className={i === 0 ? "bg-zinc-200" : "bg-white/20"} h={5} />
            </div>
            <span className="w-12 text-right text-[12px] font-bold tabular-nums text-zinc-200">{fmtNum(ch.leads)}</span>
          </div>
        </div>
      ))}
    </div>
  )
}
