// Aba Inteligência — insights estratégicos (derivados dos dados reais),
// matriz de qualidade de leads por origem, alavancas de conversão e uma
// estimativa de impacto (projeção, claramente rotulada).

import {
  Card,
  SL,
  fmtBRL,
  fmtPct,
  fmtNum,
  QUALITY_COLOR,
  QUALITY_LABEL,
  type MarketingData,
  type LeadQuality,
} from "./shared"

// Metas de referência (régua do modelo CFO). Ajustáveis sem tocar nos dados.
const META_MQL = 0.5 // 50%
const META_AG_VENDA = 0.32 // 32%

export function ViewInteligencia({ data }: { data: MarketingData }) {
  const k = data.kpis
  const lq = (data.lead_quality ?? []).filter((r) => r.vol > 0)
  const insights = buildInsights(data, lq)
  const impact = buildImpact(data)

  return (
    <div className="space-y-4">
      {/* Insights */}
      {insights.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {insights.map((ins) => (
            <Card key={ins.title} className="p-4" style={{ borderTop: `2px solid ${ins.color}55` }}>
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: ins.color }}>
                {ins.label}
              </div>
              <div className="mb-2 text-[13px] font-bold leading-tight text-zinc-100">{ins.title}</div>
              <div className="text-[11.5px] leading-relaxed text-zinc-400">{ins.body}</div>
            </Card>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Matriz de qualidade */}
        <Card className="p-5 xl:col-span-8">
          <div className="mb-4 flex items-baseline justify-between">
            <SL>Qualidade de leads por origem</SL>
            <div className="flex gap-3">
              {(["alto", "medio", "baixo"] as const).map((q) => (
                <span key={q} className="inline-flex items-center gap-1.5 text-[10.5px] text-zinc-500">
                  <span className="h-[7px] w-[7px] rounded-sm" style={{ background: bandHex(q) }} />
                  {QUALITY_LABEL[q]}
                </span>
              ))}
            </div>
          </div>
          {lq.length === 0 ? (
            <p className="py-10 text-center text-[11px] text-zinc-500">Sem dados de origem no período.</p>
          ) : (
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-b border-white/[0.06] text-[9.5px] uppercase tracking-[0.1em] text-zinc-500">
                  <th className="px-2.5 py-2 text-left">Origem</th>
                  <th className="px-2.5 py-2 text-right">Leads</th>
                  <th className="px-2.5 py-2 text-right">MQL Rate</th>
                  <th className="px-2.5 py-2 text-right">Share</th>
                  <th className="px-2.5 py-2 text-right">Qualidade</th>
                </tr>
              </thead>
              <tbody>
                {lq.map((r) => (
                  <tr key={r.source} className="border-b border-white/[0.045] hover:bg-white/[0.02]">
                    <td className="px-2.5 py-2.5 font-medium text-zinc-300">{r.source}</td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-zinc-400">{fmtNum(r.vol)}</td>
                    <td className={`px-2.5 py-2.5 text-right font-mono font-bold ${QUALITY_COLOR[r.quality]}`}>{fmtPct(r.mql_rate)}</td>
                    <td className="px-2.5 py-2.5 text-right font-mono text-zinc-500">{fmtPct(r.share, 0)}</td>
                    <td className="px-2.5 py-2.5 text-right">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em]"
                        style={{ color: bandHex(r.quality), background: `${bandHex(r.quality)}18`, border: `1px solid ${bandHex(r.quality)}30` }}
                      >
                        {r.quality}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {/* Alavancas + impacto */}
        <div className="flex flex-col gap-4 xl:col-span-4">
          <Card className="px-[18px] py-4">
            <SL className="mb-3">Alavancas de conversão</SL>
            <Lever label="MQL rate" atual={k.tx_leads_mql ?? null} meta={META_MQL} />
            <Lever label="Agendamento → venda" atual={k.tx_venda_ag ?? null} meta={META_AG_VENDA} />
          </Card>
          <Card className="px-[18px] py-4" style={{ borderTop: "2px solid rgba(34,211,238,.35)" }}>
            <div className="mb-2 text-[9px] font-bold uppercase tracking-[0.2em] text-cyan-400">Estimativa de impacto</div>
            <p className="mb-3 text-[11px] text-zinc-500">
              Se a MQL rate subir para a meta de {fmtPct(META_MQL, 0)} (hoje {fmtPct(k.tx_leads_mql, 0)}):
            </p>
            {impact.map(([l, v, c]) => (
              <div key={l} className="flex justify-between border-b border-white/[0.045] py-1.5 last:border-0">
                <span className="text-[12px] text-zinc-400">{l}</span>
                <span className={`text-[13px] font-bold tabular-nums ${c}`}>{v}</span>
              </div>
            ))}
            <p className="mt-2 text-[10px] text-zinc-600">Projeção — mantém volume de leads e ticket médio atuais.</p>
          </Card>
        </div>
      </div>
    </div>
  )
}

function bandHex(q: string) {
  return q === "alto" ? "#34d399" : q === "medio" ? "#f59e0b" : q === "baixo" ? "#ef4444" : "#71717a"
}

function Lever({ label, atual, meta }: { label: string; atual: number | null; meta: number }) {
  const gapPp = atual !== null ? (meta - atual) * 100 : null
  const ok = gapPp !== null && gapPp <= 0
  return (
    <div className="border-b border-white/[0.045] py-2 last:border-0">
      <div className="flex items-baseline justify-between">
        <span className="text-[11.5px] text-zinc-400">{label}</span>
        <span className={`font-mono text-[11.5px] font-bold ${ok ? "text-emerald-400" : "text-amber-400"}`}>
          {gapPp === null ? "—" : `${gapPp <= 0 ? "" : "+"}${gapPp.toFixed(1).replace(".", ",")} p.p.`}
        </span>
      </div>
      <div className="mt-0.5 flex gap-2.5">
        <span className="font-mono text-[10.5px] text-zinc-500">Atual {fmtPct(atual)}</span>
        <span className="font-mono text-[10.5px] text-zinc-600">→ meta {fmtPct(meta, 0)}</span>
      </div>
    </div>
  )
}

// ── geração de insights a partir dos dados reais ───────────────────────────
interface Insight {
  label: string
  title: string
  body: string
  color: string
}

function buildInsights(data: MarketingData, lq: LeadQuality[]): Insight[] {
  const out: Insight[] = []
  const k = data.kpis
  const sorted = [...lq].sort((a, b) => (b.mql_rate ?? 0) - (a.mql_rate ?? 0))
  const best = sorted[0]
  const worst = sorted[sorted.length - 1]

  if (best && best.mql_rate !== null) {
    out.push({
      label: "Oportunidade",
      color: "#34d399",
      title: `${cap(best.source)} é a origem mais qualificada`,
      body: `MQL rate de ${fmtPct(best.mql_rate)} em ${fmtNum(best.vol)} leads (${fmtPct(best.share, 0)} do volume). Vale priorizar verba e conteúdo nessa origem.`,
    })
  }
  if (worst && worst !== best && worst.mql_rate !== null && worst.mql_rate < META_MQL) {
    out.push({
      label: "Atenção",
      color: "#fb923c",
      title: `${cap(worst.source)} traz leads frios`,
      body: `MQL rate de apenas ${fmtPct(worst.mql_rate)} — abaixo da meta de ${fmtPct(META_MQL, 0)}. Revisar segmentação/criativos ou qualificar melhor antes do SDR.`,
    })
  }
  if (k.tx_leads_mql !== null && k.tx_leads_mql !== undefined) {
    const ok = k.tx_leads_mql >= META_MQL
    out.push({
      label: ok ? "Positivo" : "Atenção",
      color: ok ? "#34d399" : "#fb923c",
      title: `MQL rate geral em ${fmtPct(k.tx_leads_mql)}`,
      body: ok
        ? `Acima da meta de ${fmtPct(META_MQL, 0)} — o funil de qualificação está saudável.`
        : `Faltam ${((META_MQL - k.tx_leads_mql) * 100).toFixed(1).replace(".", ",")} p.p. para a meta de ${fmtPct(META_MQL, 0)}.`,
    })
  }
  if (k.roas !== null) {
    const ok = k.roas >= 3
    out.push({
      label: ok ? "Positivo" : "Atenção",
      color: ok ? "#34d399" : "#fb923c",
      title: `ROAS de ${k.roas.toFixed(1).replace(".", ",")}x`,
      body: `Receita (montante) sobre investimento em mídia. ${ok ? "Retorno saudável no período." : "Abaixo de 3x — revisar mix de canais e CPL."}`,
    })
  }
  return out.slice(0, 4)
}

function buildImpact(data: MarketingData): Array<[string, string, string]> {
  const k = data.kpis
  const totalLeads = data.funil.total_leads
  const txAgVenda = k.tx_venda_ag ?? 0
  const txLeadsAg = k.tx_leads_ag ?? (data.funil.total_leads > 0 ? data.funil.agendamentos / data.funil.total_leads : 0)
  const ticket = k.ticket_medio ?? 0
  const atualMql = k.tx_leads_mql ?? 0
  const deltaMql = Math.max(META_MQL - atualMql, 0)
  const leadsAdic = totalLeads * deltaMql
  // MQLs adicionais → agendamentos → vendas, usando as taxas reais do funil.
  const agAdic = leadsAdic * txLeadsAg
  const vendasAdic = agAdic * txAgVenda
  const receitaAdic = vendasAdic * ticket
  return [
    ["MQLs adicionais / período", `~${fmtNum(leadsAdic)}`, "text-zinc-100"],
    ["Vendas adicionais", `~${fmtNum(vendasAdic)}`, "text-emerald-400"],
    ["Receita adicional", `~${fmtBRL(receitaAdic)}`, "text-emerald-400"],
  ]
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
