// Aba Campanhas — strip de resumo + tabela de campanhas (tráfego pago).
// Investimento, leads e CPL são por campanha (reais). ROAS/CAC/MQL por
// campanha não são atribuíveis (vendas não trazem UTM/campanha), então o
// ROAS exibido é o geral do período; a tabela mostra share do investimento.

import { Card, Rail, fmtBRL, fmtBRLcompact, fmtNum, type MarketingData } from "./shared"

export function ViewCampanhas({ data }: { data: MarketingData }) {
  const rows = data.top_campaigns ?? []
  const k = data.kpis
  const totalInv = rows.reduce((a, r) => a + r.spend, 0)
  const totalLeads = rows.reduce((a, r) => a + r.leads, 0)
  const avgCpl = totalLeads > 0 ? totalInv / totalLeads : null
  const maxInv = Math.max(...rows.map((r) => r.spend), 1)

  return (
    <div className="space-y-4">
      {/* Summary strip */}
      <Card className="py-3.5">
        <div className="flex flex-wrap divide-x divide-white/[0.07]">
          <SummaryCell label="Investimento total" value={fmtBRLcompact(totalInv)} sub={`${rows.length} campanhas`} />
          <SummaryCell label="Total de leads (pagos)" value={fmtNum(totalLeads)} sub="campanhas ativas" />
          <SummaryCell label="CPL médio" value={avgCpl !== null ? fmtBRL(avgCpl) : "—"} sub="média ponderada" />
          <SummaryCell
            label="ROAS (período)"
            value={k.roas !== null ? `${k.roas.toFixed(1).replace(".", ",")}x` : "—"}
            sub="montante / invest."
            color={(k.roas ?? 0) >= 3 ? "text-emerald-400" : "text-amber-400"}
          />
          <SummaryCell label="Vendas atribuídas" value={fmtNum(k.vendas_atribuidas)} sub="no período" color="text-emerald-400" />
        </div>
      </Card>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <p className="py-12 text-center text-[12px] text-zinc-500">Sem campanhas com investimento no período.</p>
        ) : (
          <table className="w-full">
            <thead className="border-b border-white/[0.06] bg-white/[0.02]">
              <tr className="text-[9.5px] uppercase tracking-[0.12em] text-zinc-500">
                <th className="px-4 py-3 text-left">#</th>
                <th className="px-4 py-3 text-left">Campanha</th>
                <th className="px-4 py-3 text-left">Canal</th>
                <th className="px-4 py-3 text-right">Invest.</th>
                <th className="px-4 py-3 text-right">Leads</th>
                <th className="px-4 py-3 text-right">CPL</th>
                <th className="px-4 py-3 text-right">Share</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const share = totalInv > 0 ? (r.spend / totalInv) * 100 : 0
                return (
                  <tr key={r.nome} className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]">
                    <td className="px-4 py-3 text-center font-mono text-[11px] text-zinc-600">{String(i + 1).padStart(2, "0")}</td>
                    <td className="px-4 py-3 text-[12.5px] font-semibold text-zinc-300" title={r.nome}>
                      <div className="line-clamp-1 max-w-[360px]">{r.nome}</div>
                    </td>
                    <td className="px-4 py-3 text-[12px] text-zinc-400">{r.canal ?? "—"}</td>
                    <td className="px-4 py-3 text-right text-[12.5px] font-semibold tabular-nums text-zinc-100">{fmtBRLcompact(r.spend)}</td>
                    <td className="px-4 py-3 text-right text-[12px] tabular-nums text-zinc-400">{fmtNum(r.leads)}</td>
                    <td className="px-4 py-3 text-right text-[12px] tabular-nums text-zinc-400">{r.cpl !== null ? fmtBRL(r.cpl) : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono text-[11px] text-zinc-500">{share.toFixed(0)}%</td>
                    <td className="w-28 px-4 py-3">
                      <Rail pct={(r.spend / maxInv) * 100} className={i === 0 ? "bg-violet-400/80" : "bg-zinc-500/40"} h={4} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>
      <p className="text-[10.5px] text-zinc-600">
        ROAS, CAC e MQL por campanha não são exibidos porque as vendas não carregam UTM/campanha de origem —
        a atribuição por campanha não é confiável. Os totais de ROAS e vendas são do período.
      </p>
    </div>
  )
}

function SummaryCell({
  label,
  value,
  sub,
  color = "text-zinc-100",
}: {
  label: string
  value: string
  sub: string
  color?: string
}) {
  return (
    <div className="min-w-[150px] flex-1 px-5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{label}</div>
      <div className={`mt-1.5 text-[17px] font-bold tabular-nums ${color}`}>{value}</div>
      <div className="mt-0.5 text-[10.5px] text-zinc-500">{sub}</div>
    </div>
  )
}
