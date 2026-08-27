// Mocks de tools — geram dados plausíveis pra avaliar como o LLM
// formata respostas finais sem precisar bater no banco real.
//
// Cada função recebe `input` (argumentos da tool) e retorna um payload
// que parece com o que `lib/chat/tools.ts` retornaria.

interface Random { next(): number }
function mulberry32(seed: number): Random {
  let a = seed
  return {
    next() {
      a |= 0
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
  }
}

// Seed determinístico pra cada tool call (mesmo input → mesma resposta)
function seedFromInput(name: string, input: unknown): number {
  const s = name + JSON.stringify(input ?? {})
  let h = 0
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return Math.abs(h) || 1
}

const PERIODS_LABEL: Record<string, { days: number; label: string }> = {
  today: { days: 1, label: "hoje" },
  yesterday: { days: 1, label: "ontem" },
  this_week: { days: 7, label: "essa semana" },
  last_week: { days: 7, label: "semana passada" },
  last_7_days: { days: 7, label: "últimos 7 dias" },
  last_30_days: { days: 30, label: "últimos 30 dias" },
  this_month: { days: 22, label: "este mês até hoje" },
  last_month: { days: 30, label: "mês passado" },
  this_quarter: { days: 70, label: "trimestre atual" },
  ytd: { days: 154, label: "YTD" },
  previous_year: { days: 365, label: "ano anterior" },
}

function approxValueForMetric(metric: string, period: string, rand: Random): number {
  const days = PERIODS_LABEL[period]?.days ?? 30
  const dailyByMetric: Record<string, number> = {
    receita_total: 165_000,
    faturamento: 165_000,
    cash_collected: 75_000,
    receita_vendas_novas: 95_000,
    receita_renovacoes: 50_000,
    receita_ascensoes: 20_000,
    ticket_medio: 18_500,
    ticket_medio_vendas_novas: 21_000,
    cac: 1_850,
    spend_marketing: 26_000,
    no_show_rate: 0.24,
    show_rate: 0.72,
    conversion_rate: 0.034,
    quantidade_vendas: 11.5,
    quantidade_renovacoes: 4.2,
    quantidade_ascensoes: 1.1,
    leads_total: 320,
    mqls: 92,
    agendamentos: 38,
    reunioes: 5,
  }
  const base = dailyByMetric[metric] ?? 12_000
  const variance = 0.85 + rand.next() * 0.3  // ±15%
  if (metric.endsWith("_rate") || metric.includes("ratio")) {
    return base * variance
  }
  return base * days * variance
}

function fmtBRL(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(2)}M`
  if (Math.abs(v) >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`
  return `R$ ${v.toFixed(0)}`
}

// ──────────────────────────────────────────────────────────────────
// Tool handlers
// ──────────────────────────────────────────────────────────────────

function mockGetMetric(input: { metric: string; period: string; comparison?: string }): unknown {
  const rand = mulberry32(seedFromInput("get_metric", input))
  const period = input.period ?? "this_month"
  const current = approxValueForMetric(input.metric, period, rand)
  const isRate = input.metric.endsWith("_rate") || input.metric.includes("rate")

  const out: Record<string, unknown> = {
    metric: input.metric,
    period_label: PERIODS_LABEL[period]?.label ?? period,
    value: Math.round(current),
    formatted: isRate ? `${(current * 100).toFixed(1)}%` : fmtBRL(current),
  }

  if (input.comparison) {
    const prev = current * (0.85 + rand.next() * 0.3)
    const delta = (current - prev) / prev
    out.previous = Math.round(prev)
    out.previous_formatted = isRate ? `${(prev * 100).toFixed(1)}%` : fmtBRL(prev)
    out.delta_pct = +(delta * 100).toFixed(1)
    out.comparison_label = input.comparison === "previous_period" ? "período anterior" : "ano anterior"
  }

  return out
}

function mockSearchContext(input: { query: string; limit?: number }): unknown {
  const rand = mulberry32(seedFromInput("search_context", input))
  const limit = Math.min(input.limit ?? 5, 8)
  const fragments = [
    `Daily Forecast Closers · 2026-05-28 — Helena mencionou que tá com 3 deals grandes em closing pra essa semana, todos PDA Pro acima de R$ 25k.`,
    `Comitê Estratégico · 2026-05-21 — decisão: ajustar mix de campanhas com foco em PDA Starter pra próximo trimestre, dado que ticket caiu 12%.`,
    `Daily Blitz SDRs · 2026-05-30 — Carol relatou queda em show-rate por lead morno entrando pós-feriado de Páscoa.`,
    `Sala de Guerra · 2026-05-15 — discussão sobre churn em AUR: 3 cancelamentos em maio, possível padrão.`,
    `Onboarding Marina Rocha · 2025-08-12 — fechamento de meta acelerada nos primeiros 60 dias.`,
    `Treinamento de Aquisição · 2026-04-10 — playbook atualizado: sequência de follow-up reduzida de 7 pra 5 toques.`,
    `Abertura de Sprint · 2026-05-26 — OKR Q2: bater R$ 18M em Aquisição (vs R$ 14M Q1). Pendente reuniao com diretoria.`,
  ]
  // pega N aleatórios
  const picked: string[] = []
  for (let i = 0; i < limit && i < fragments.length; i++) {
    const idx = Math.floor(rand.next() * fragments.length)
    if (!picked.includes(fragments[idx])) picked.push(fragments[idx])
  }
  return {
    query: input.query,
    results_count: picked.length,
    results: picked.map((text, i) => ({
      doc_id: `doc-${i + 1}`,
      type: "reuniao",
      date: "2026-05-" + (15 + i * 3).toString().padStart(2, "0"),
      excerpt: text,
      relevance_score: +(0.95 - i * 0.07).toFixed(2),
    })),
  }
}

function mockGetEvents(input: { start_date: string; end_date: string; limit?: number }): unknown {
  return {
    range: { start: input.start_date, end: input.end_date },
    events: [
      { data: "2026-05-21", titulo: "Tiradentes (feriado nacional)", tipo: "feriado", dominio: "agenda" },
      { data: "2026-05-15", titulo: "Marina Rocha em licença médica", tipo: "ausencia", dominio: "rh" },
      { data: "2026-05-08", titulo: "Lançamento campanha PDA Starter Maio", tipo: "campanha", dominio: "marketing" },
      { data: "2026-05-02", titulo: "Ajuste de tracking pixel Meta Ads", tipo: "mudanca_tecnica", dominio: "marketing" },
    ].slice(0, input.limit ?? 50),
  }
}

function mockListMetrics(): unknown {
  return {
    metrics: [
      { metric: "receita_total", description: "Receita bruta total (faturamento)" },
      { metric: "cash_collected", description: "Dinheiro efetivamente recebido" },
      { metric: "receita_vendas_novas", description: "Receita só de Aquisição" },
      { metric: "receita_renovacoes", description: "Receita só de Renovação" },
      { metric: "ticket_medio", description: "Ticket médio do período" },
      { metric: "cac", description: "Custo de Aquisição (ads / vendas novas)" },
      { metric: "show_rate", description: "Taxa de comparecimento" },
      { metric: "no_show_rate", description: "Taxa de no-show" },
      { metric: "conversion_rate", description: "Conversão geral funil" },
    ],
  }
}

function mockComparePeriods(input: { metric: string; period_a: unknown; period_b: unknown }): unknown {
  const rand = mulberry32(seedFromInput("compare_periods", input))
  const a = approxValueForMetric(input.metric, "this_month", rand)
  const b = a * (0.8 + rand.next() * 0.4)
  return {
    metric: input.metric,
    period_a: { label: "A", value: Math.round(a), formatted: fmtBRL(a) },
    period_b: { label: "B", value: Math.round(b), formatted: fmtBRL(b) },
    delta_pct: +(((a - b) / b) * 100).toFixed(1),
  }
}

function mockDetectAnomalies(_input: { sensitivity?: string }): unknown {
  return {
    period_compared: "últimos 7d vs 7d anteriores",
    anomalies: [
      { metric: "show_rate", direction: "down", current: 0.62, previous: 0.74, delta_pct: -16.2, severity: "high" },
      { metric: "cac", direction: "up", current: 2100, previous: 1750, delta_pct: 20.0, severity: "medium" },
      { metric: "ticket_medio_vendas_novas", direction: "down", current: 18500, previous: 22000, delta_pct: -15.9, severity: "medium" },
    ],
  }
}

function mockGetForecast(input: { metric: string; horizon_days?: number }): unknown {
  const rand = mulberry32(seedFromInput("get_forecast", input))
  const days = input.horizon_days ?? 30
  const point = approxValueForMetric(input.metric, "this_month", rand) * (days / 22)
  return {
    metric: input.metric,
    horizon_days: days,
    point_estimate: Math.round(point),
    formatted: fmtBRL(point),
    lower_bound: Math.round(point * 0.85),
    upper_bound: Math.round(point * 1.18),
    model: "prophet",
    confidence: 0.85,
  }
}

function mockListDatabaseTables(): unknown {
  return {
    tables: [
      { table: "vendas", schema: "public", columns: ["id", "data_fechamento", "closer", "sdr", "montante", "receita", "produto"] },
      { table: "vendas_recentes", schema: "public", columns: ["id", "data_venda", "closer", "sdr", "montante", "produto", "categoria"] },
      { table: "cs_renovacoes_ascensoes", schema: "public", columns: ["id", "data_fechamento", "guardia", "vendedora", "montante", "tipo_oportunidade"] },
      { table: "hub", schema: "public", columns: ["id", "data_referencia_fechamento_date", "closer", "sdr", "valor", "receita", "tipo_venda"] },
      { table: "agendamentos", schema: "public", columns: ["id", "data_agendamento", "lead_nome", "comparecimento"] },
      { table: "leads", schema: "public", columns: ["id", "data", "score_lead", "fonte"] },
    ],
  }
}

function mockRunSql(input: { sql: string }): unknown {
  const rand = mulberry32(seedFromInput("run_sql", input))
  const sql = input.sql ?? ""
  // Heuristica: se tem closer, devolve top closers; se tem produto, top produtos; etc.
  const closers = ["Helena Bracco", "João Pedro Nunes", "Marina Rocha", "Júlia Rocha"]
  const sdrs = ["Bianca Teixeira", "Fernanda Teixeira", "Carol Prado", "Vitória Camargo", "Alice Moreno"]
  const produtos = ["PDA Pro", "PDA Starter", "AUR"]
  let rows: Record<string, unknown>[] = []
  if (/closer/i.test(sql)) {
    rows = closers.map((c, i) => ({
      closer: c,
      qtd: 22 - i * 4 + Math.floor(rand.next() * 6),
      valor_total: 1200000 - i * 250000 + Math.floor(rand.next() * 100000),
    }))
  } else if (/produto/i.test(sql)) {
    rows = produtos.map((p, i) => ({
      produto: p,
      qtd: 35 - i * 10,
      valor_total: 1800000 - i * 600000,
    }))
  } else if (/sdr/i.test(sql)) {
    rows = sdrs.map((s, i) => ({
      sdr: s,
      agendamentos: 45 - i * 5,
      show_rate: +(0.78 - i * 0.04).toFixed(2),
    }))
  } else {
    rows = [{ total: Math.round(approxValueForMetric("receita_total", "this_month", rand)) }]
  }
  return {
    sql: sql.slice(0, 200),
    rows_count: rows.length,
    rows: rows.slice(0, 50),
  }
}

// ──────────────────────────────────────────────────────────────────
// Dispatcher
// ──────────────────────────────────────────────────────────────────

export function mockTool(name: string, input: unknown): unknown {
  const i = (input ?? {}) as Record<string, unknown>
  try {
    switch (name) {
      case "get_metric":
        return mockGetMetric(i as Parameters<typeof mockGetMetric>[0])
      case "list_metrics":
        return mockListMetrics()
      case "search_context":
        return mockSearchContext(i as Parameters<typeof mockSearchContext>[0])
      case "get_events":
        return mockGetEvents(i as Parameters<typeof mockGetEvents>[0])
      case "get_forecast":
        return mockGetForecast(i as Parameters<typeof mockGetForecast>[0])
      case "compare_periods":
        return mockComparePeriods(i as Parameters<typeof mockComparePeriods>[0])
      case "detect_anomalies":
        return mockDetectAnomalies(i as Parameters<typeof mockDetectAnomalies>[0])
      case "list_database_tables":
        return mockListDatabaseTables()
      case "run_sql":
        return mockRunSql(i as Parameters<typeof mockRunSql>[0])
      case "simulate_scenario":
        return { result: "simulação não suportada no mock — assume mesma trajetória do baseline" }
      default:
        return { error: `tool ${name} não suportada no mock` }
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}
