"use client"

/**
 * Auditoria de Time — Blueprint Final
 * ─────────────────────────────────────
 * HEADER: KPIs gerais
 * ALERTAS: acao imediata
 * CARDS CLOSERS: 1 metrica (faturamento), % meta, ritmo
 * CARDS SDRs: 1 metrica (agendamentos), % meta, ritmo
 * RANKINGS: comparacao profunda (6 rankings)
 *
 * REGRA DE OURO: cada card responde em 3 segundos
 * - Esta bem ou mal?
 * - Esta entregando meta?
 * - Esta no ritmo?
 */

import { Card, CardContent } from "@/components/ui/card"
import { useCounter } from "@/hooks/use-counter"
import type { DashboardData } from "@/lib/types"
import { fmt, fmtNum } from "@/lib/format"

// ── Status BASEADO NO RITMO (nao na % mensal absoluta) ─────────────────
// No inicio do mes, estar em 5% nao e critico se o esperado e 5%.
// Critico = estar significativamente ABAIXO do ritmo esperado.

function ritmoCalc(pct: number, elapsed: number, total: number) {
  const expected = total > 0 ? Math.round((elapsed / total) * 100) : 0
  const diff = Math.round(pct - expected)
  const color = diff >= 5 ? "#16a34a" : diff >= -5 ? "#f97316" : diff >= -15 ? "#eab308" : "#dc2626"
  return { diff, color, label: `${diff >= 0 ? "+" : ""}${diff} p.p.`, expected }
}

function statusFromRitmo(diff: number): { color: string; label: string } {
  if (diff >= 5) return { color: "#16a34a", label: "ACIMA" }
  if (diff >= -5) return { color: "#f97316", label: "NO RITMO" }
  if (diff >= -15) return { color: "#eab308", label: "ATENCAO" }
  return { color: "#dc2626", label: "CRITICO" }
}

function statusColor(diff: number): string {
  return statusFromRitmo(diff).color
}

function SL({ children }: { children: string }) {
  return <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold mb-3">{children}</p>
}

// ── Person Card (minimalista) ──────────────────────────────────────────

function PersonCard({ name, mainValue, mainLabel, meta, pct, ritmo }: {
  name: string
  mainValue: string; mainLabel: string; meta: string
  pct: number; ritmo: { diff: number; color: string; label: string; expected: number }
}) {
  const st = statusFromRitmo(ritmo.diff)
  return (
    <Card className="card-hover">
      <CardContent className="p-4">
        {/* Nome + Status (baseado no RITMO, nao na % absoluta) */}
        <div className="flex items-center justify-between mb-3">
          <p className="text-[13px] font-semibold truncate">{name}</p>
          <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
            style={{ color: st.color, background: `${st.color}15`, border: `1px solid ${st.color}30` }}>
            {st.label}
          </span>
        </div>
        {/* Numero principal */}
        <p className="text-2xl font-bold font-heading tabular-nums">{mainValue}</p>
        <p className="text-[10px] text-muted-foreground">{mainLabel}: {meta}</p>
        {/* % meta + barra */}
        <div className="mt-2">
          <div className="flex justify-between mb-0.5">
            <span className="text-[11px] tabular-nums text-muted-foreground">{pct}% da meta</span>
            <span className="text-[10px] tabular-nums text-muted-foreground">esperado: {ritmo.expected}%</span>
          </div>
          <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all duration-700"
              style={{ width: `${Math.min(pct, 100)}%`, background: st.color }} />
          </div>
        </div>
        {/* Ritmo */}
        <p className="text-[10px] font-semibold tabular-nums mt-1.5" style={{ color: ritmo.color }}>
          Ritmo: {ritmo.label} {ritmo.diff >= -5 ? "" : "abaixo"}
        </p>
      </CardContent>
    </Card>
  )
}

// ── Mini Ranking ───────────────────────────────────────────────────────

function MiniRanking({ title, items }: {
  title: string; items: { name: string; value: string; pct?: number }[]
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground font-semibold mb-2">{title}</p>
        <div className="space-y-1.5">
          {items.map((item, i) => {
            const medals = ["", "", "", ""]
            const medal = i < 3 ? medals[i] : `${i + 1}.`
            return (
              <div key={item.name} className="flex items-center justify-between">
                <span className="text-[12px] flex items-center gap-1.5">
                  <span className="w-5 text-center text-muted-foreground">{medal}</span>
                  <span className={i === 0 ? "font-semibold" : ""}>{item.name}</span>
                </span>
                <span className="text-[12px] font-semibold tabular-nums" style={{ color: item.pct !== undefined ? statusColor(item.pct) : undefined }}>
                  {item.value}
                </span>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

// ── Main ───────────────────────────────────────────────────────────────

export function ViewAudit({ data, year, month }: { data: DashboardData & { attendance?: any }; year: number; month: number }) {
  const attendance = (data as any).attendance
  const { kpis, metas } = data

  // Dias uteis
  const today = new Date()
  const startOfMonth = new Date(year, month - 1, 1)
  let diasElapsed = 0, diasTotal = 0
  for (let d = new Date(startOfMonth); d.getMonth() === month - 1; d.setDate(d.getDate() + 1)) {
    if (d.getDay() > 0 && d.getDay() < 6) {
      diasTotal++
      if (d <= today) diasElapsed++
    }
  }

  const taxaFechamento = kpis.total_agendamentos > 0
    ? Math.round((kpis.volume_vendas / kpis.total_agendamentos) * 100) : 0

  // Enrich closers
  const closers = data.closers.map((c: any) => {
    const pctMeta = c.pct_meta_fat || 0
    const ritmo = ritmoCalc(pctMeta, diasElapsed, diasTotal)
    const att = attendance?.by_closer?.find((a: any) => a.name === c.name)
    const reunioes = att ? att.total : 0
    const conv = reunioes > 0 ? Math.round((c.vendas / reunioes) * 100) : 0
    const ticket = c.vendas > 0 ? Math.round(c.faturamento / c.vendas) : 0
    return { ...c, pctMeta, ritmo, reunioes, conv, ticket }
  })

  // Enrich SDRs
  const sdrs = data.sdrs.map((s: any) => {
    const pctMeta = s.pct_meta_agend || 0
    const ritmo = ritmoCalc(pctMeta, diasElapsed, diasTotal)
    return { ...s, pctMeta, ritmo }
  })

  // Alertas REALISTAS — baseados no ritmo, nao na % absoluta
  // No dia 3 do mes, estar em 10% nao e critico se o esperado e 14%.
  // Critico = ritmo >15 p.p. abaixo do esperado.
  const alerts: string[] = []
  const closersCrit = closers.filter((c: any) => c.ritmo.diff < -15)
  const closersAttn = closers.filter((c: any) => c.ritmo.diff >= -15 && c.ritmo.diff < -5)
  const sdrsCrit = sdrs.filter((s: any) => s.ritmo.diff < -15)
  const sdrsAttn = sdrs.filter((s: any) => s.ritmo.diff >= -15 && s.ritmo.diff < -5)

  if (closersCrit.length > 0) alerts.push(`${closersCrit.length} closer(s) com ritmo critico (>15 p.p. abaixo)`)
  if (sdrsCrit.length > 0) alerts.push(`${sdrsCrit.length} SDR(s) com ritmo critico de agendamento`)
  // Zero producao so e alerta se ja passaram pelo menos 3 dias uteis
  if (diasElapsed >= 3) {
    const zeroProd = [...closers.filter((c: any) => c.vendas === 0), ...sdrs.filter((s: any) => s.agendamentos === 0)]
    if (zeroProd.length > 0) alerts.push(`${zeroProd.length} pessoa(s) sem producao em ${diasElapsed} dias uteis`)
  }

  // Rankings
  const closersByMeta = [...closers].sort((a: any, b: any) => (b.ritmo?.diff || 0) - (a.ritmo?.diff || 0))
  const closersByConv = [...closers].sort((a: any, b: any) => (b.conv || 0) - (a.conv || 0))
  const closersByTicket = [...closers].sort((a: any, b: any) => (b.ticket || 0) - (a.ticket || 0))
  const sdrsByMeta = [...sdrs].sort((a: any, b: any) => (b.ritmo?.diff || 0) - (a.ritmo?.diff || 0))

  return (
    <div className="space-y-5 view-enter">

      {/* HEADER — KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: "Faturamento", value: fmt(kpis.faturamento), sub: `${metas.pct_faturamento}% da meta` },
          { label: "Vendas", value: String(kpis.volume_vendas), sub: `Meta: ${(metas as any).vendas || metas.fechamentos}` },
          { label: "Ticket Medio", value: fmt(kpis.ticket_medio) },
          { label: "Agendamentos", value: String(kpis.total_agendamentos), sub: `Meta: ${metas.agendamentos}` },
          { label: "Conversao", value: `${taxaFechamento}%`, sub: "agend → venda" },
          { label: "Dias Uteis", value: `${diasElapsed}/${diasTotal}`, sub: `${diasTotal - diasElapsed} restantes` },
        ].map(k => (
          <Card key={k.label} className="card-hover">
            <CardContent className="p-3">
              <p className="text-[9px] uppercase tracking-[0.15em] text-muted-foreground">{k.label}</p>
              <p className="text-lg font-bold font-heading tabular-nums">{k.value}</p>
              {k.sub && <p className="text-[9px] text-muted-foreground">{k.sub}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ALERTAS */}
      {alerts.length > 0 && (
        <Card className="border-signal-danger/20">
          <CardContent className="p-3">
            {alerts.map((a, i) => (
              <p key={i} className="text-[11px] text-signal-danger flex items-center gap-2 mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-signal-danger flex-shrink-0" /> {a}
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {/* CARDS CLOSERS */}
      <SL>Closers</SL>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {closers.map((c: any) => (
          <PersonCard key={c.name}
            name={c.name}
            mainValue={fmt(c.faturamento)}
            mainLabel="Meta"
            meta={fmt(c.meta_fat || 0)}
            pct={c.pctMeta}
            ritmo={c.ritmo}
          />
        ))}
      </div>

      {/* CARDS SDRs */}
      <SL>SDRs</SL>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {sdrs.map((s: any) => (
          <PersonCard key={s.name}
            name={s.name}
            mainValue={String(s.agendamentos)}
            mainLabel="Meta"
            meta={String(s.meta_agend || 0)}
            pct={s.pctMeta}
            ritmo={s.ritmo}
          />
        ))}
      </div>

      {/* RANKINGS */}
      <SL>Rankings Comparativos</SL>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <MiniRanking title="Closers — Ritmo de Faturamento"
          items={closersByMeta.map((c: any) => ({
            name: c.name,
            value: `${c.ritmo.diff >= 0 ? "+" : ""}${c.ritmo.diff} p.p.`,
            pct: c.ritmo.diff >= 5 ? 100 : c.ritmo.diff >= -5 ? 70 : c.ritmo.diff >= -15 ? 40 : 0
          }))} />
        <MiniRanking title="Closers — Conversao"
          items={closersByConv.map((c: any) => ({ name: c.name, value: `${c.conv}%` }))} />
        <MiniRanking title="Closers — Ticket Medio"
          items={closersByTicket.map((c: any) => ({ name: c.name, value: fmt(c.ticket) }))} />
        <MiniRanking title="SDRs — Ritmo de Agendamentos"
          items={sdrsByMeta.map((s: any) => ({
            name: s.name,
            value: `${s.ritmo.diff >= 0 ? "+" : ""}${s.ritmo.diff} p.p.`,
            pct: s.ritmo.diff >= 5 ? 100 : s.ritmo.diff >= -5 ? 70 : s.ritmo.diff >= -15 ? 40 : 0
          }))} />
        <MiniRanking title="SDRs — Faturamento Gerado"
          items={[...sdrs].sort((a: any, b: any) => b.faturamento - a.faturamento).map((s: any) => ({ name: s.name, value: fmt(s.faturamento) }))} />
        <MiniRanking title="SDRs — Leads"
          items={[...sdrs].sort((a: any, b: any) => b.leads - a.leads).map((s: any) => ({ name: s.name, value: String(s.leads) }))} />
      </div>

      {/* GARGALO DO FUNIL */}
      <SL>Gargalo do Funil</SL>
      <Card>
        <CardContent className="p-4">
          <div className="space-y-1">
            {[
              { name: "Leads", value: kpis.total_leads, color: "#e4e4e7" },
              { name: "MQL", value: kpis.total_mql, color: "#3b82f6" },
              { name: "Agendamentos", value: kpis.total_agendamentos, color: "#eab308" },
              { name: "Vendas", value: kpis.volume_vendas, color: "#16a34a" },
            ].map((s, i, arr) => {
              const max = arr[0].value || 1
              const width = Math.max((s.value / max) * 100, 5)
              const prev = i > 0 ? arr[i - 1].value : 0
              const conv = prev > 0 ? Math.round((s.value / prev) * 100) : 0
              return (
                <div key={s.name}>
                  {i > 0 && (
                    <p className="text-center text-[10px] py-0.5">
                      <span className="font-semibold tabular-nums" style={{ color: s.color }}>{conv}%</span>
                      <span className="text-muted-foreground ml-1">{arr[i-1].name} → {s.name}</span>
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <span className="w-20 text-[11px] font-medium" style={{ color: s.color }}>{s.name}</span>
                    <div className="flex-1 h-6 rounded" style={{ background: `${s.color}10` }}>
                      <div className="h-full rounded flex items-center px-2 transition-all duration-700"
                        style={{ width: `${width}%`, background: `${s.color}30` }}>
                        <span className="text-[11px] font-bold tabular-nums" style={{ color: s.color }}>{fmtNum(s.value)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
