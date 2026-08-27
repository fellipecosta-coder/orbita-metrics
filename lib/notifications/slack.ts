// Notificações Slack via incoming webhook.
//
// Configurar via env: SLACK_ALERTS_WEBHOOK_URL (canal #alerts-data por convenção).

export interface SlackBlock {
  type: string
  // shape varia por block type — não vamos tipar profundamente
  [k: string]: unknown
}

export async function postSlackMessage(
  text: string,
  blocks?: SlackBlock[],
  webhookUrl?: string
): Promise<boolean> {
  const url = webhookUrl || process.env.SLACK_ALERTS_WEBHOOK_URL
  if (!url) {
    console.warn("[slack] webhook ausente — pulando")
    return false
  }
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, blocks }),
    })
    return resp.ok
  } catch (err) {
    console.warn(
      "[slack] post error:",
      err instanceof Error ? err.message : String(err)
    )
    return false
  }
}

/** Constrói um Slack message bloco-rico pra anomalia detectada no briefing. */
export function buildAnomalyMessage(
  date: string,
  anomalias: Array<{
    metrica?: string
    severidade?: string
    valor?: number
    baseline_30d?: number
    delta_pct?: number
    playbook_sugerido?: string
  }>
): { text: string; blocks: SlackBlock[] } {
  const altas = anomalias.filter((a) => a.severidade === "alta" || a.severidade === "anomalia_alta")
  const ringbell = altas.length > 0 ? ":rotating_light:" : ":warning:"
  const header = `${ringbell} Órbita Metrics — ${altas.length || anomalias.length} anomalia(s) em ${date}`

  const blocks: SlackBlock[] = [
    {
      type: "header",
      text: { type: "plain_text", text: header, emoji: true },
    },
    { type: "divider" },
  ]

  for (const a of anomalias.slice(0, 8)) {
    const sev = a.severidade ?? "media"
    const pct = a.delta_pct != null ? (a.delta_pct * 100).toFixed(1) + "%" : "?"
    const baseline = a.baseline_30d != null ? a.baseline_30d.toLocaleString("pt-BR") : "?"
    const valor = a.valor != null ? a.valor.toLocaleString("pt-BR") : "?"
    const playbookLine = a.playbook_sugerido
      ? `\n📘 Playbook: \`${a.playbook_sugerido}\``
      : ""
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          `*${a.metrica ?? "métrica"}* — severidade *${sev}*\n` +
          `Valor: \`${valor}\` · Baseline 30d: \`${baseline}\` · Δ ${pct}` +
          playbookLine,
      },
    })
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `📊 Veja detalhes em <${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/chat|Órbita Metrics chat>`,
      },
    ],
  })

  return { text: header, blocks }
}

// ── Relatório semanal (geral) → mensagem Slack para o time ──
interface WeeklyReportLike {
  periodo?: { label?: string; start?: string; end?: string }
  geral?: { faturamento?: number; delta_pct?: number | null; nova?: number; renovacao?: number; ascensao?: number }
  closers?: Array<{ name: string; faturamento: number; vendas: number }>
  marketing?: { spend?: number; leads_pagos?: number; cpl?: number }
  leads?: number; mql?: number; show_rate?: number; funil_conv?: string
  alertas?: Array<{ text: string }>
}

function _money(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2).replace(".", ",")}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${Math.round(v)}`
}

/** Constrói a mensagem Slack do relatório semanal completo. */
export function buildWeeklyReportMessage(d: WeeklyReportLike): { text: string; blocks: SlackBlock[] } {
  const g = d.geral ?? {}
  const periodo = d.periodo?.start && d.periodo?.end ? `${d.periodo.start} → ${d.periodo.end}` : (d.periodo?.label ?? "semana")
  const wow = g.delta_pct != null ? ` (${g.delta_pct >= 0 ? "+" : ""}${g.delta_pct.toFixed(1).replace(".", ",")}% vs. semana anterior)` : ""
  const header = `📊 Relatório Semanal Órbita — ${periodo}`

  const topClosers = (d.closers ?? []).slice(0, 5)
    .map((c, i) => `${i + 1}. *${c.name}* — ${_money(c.faturamento)} · ${c.vendas}v`).join("\n") || "—"

  const blocks: SlackBlock[] = [
    { type: "header", text: { type: "plain_text", text: header, emoji: true } },
    {
      type: "section",
      text: { type: "mrkdwn", text: `*Faturamento geral:* ${_money(g.faturamento ?? 0)}${wow}\n` +
        `Novas ${_money(g.nova ?? 0)} · Renovações ${_money(g.renovacao ?? 0)} · Ascensões ${_money(g.ascensao ?? 0)}` },
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: `*Funil:* ${(d.leads ?? 0).toLocaleString("pt-BR")} leads · ${(d.mql ?? 0).toLocaleString("pt-BR")} MQL · ` +
        `show ${d.show_rate ? d.show_rate + "%" : "—"} · conv. ${d.funil_conv ?? "—"}` },
    },
    { type: "section", text: { type: "mrkdwn", text: `*Top closers:*\n${topClosers}` } },
  ]

  if (d.marketing) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `*Marketing:* invest. ${_money(d.marketing.spend ?? 0)} · ` +
        `${(d.marketing.leads_pagos ?? 0).toLocaleString("pt-BR")} leads pagos · CPL ${d.marketing.cpl ? _money(d.marketing.cpl) : "—"}` },
    })
  }
  const alertas = (d.alertas ?? []).slice(0, 4).map((a) => `• ${a.text}`).join("\n")
  if (alertas) blocks.push({ type: "section", text: { type: "mrkdwn", text: `*Alertas:*\n${alertas}` } })

  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: `📈 Relatório completo em <${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/reports|Órbita Metrics · Reports>` }],
  })

  return { text: header, blocks }
}
