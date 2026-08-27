// Motor de execução de métricas — Camada 1 PRD.
//
// Substitui placeholders {{date_filter}} e {{dimension_filters}} no sql_template,
// aplica default_filters, valida dimensions/filters contra o YAML e executa no Supabase.

import { createClient } from "@supabase/supabase-js"
import { getMetric } from "./loader"
import { resolvePeriod, previousPeriod } from "./periods"
import type {
  DimensionFilter,
  MetricDefinition,
  MetricsQueryRequest,
  MetricsQueryResponse,
} from "./types"

// Cliente Supabase com service role (server-side only)
// Não usar o cliente do browser/SSR aqui — queries arbitrárias precisam de role privilegiada
function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY ausente. Configure no .env.local pra rodar metrics_engine."
    )
  }
  return createClient(url, key, { auth: { persistSession: false } })
}

// ===================== VALIDAÇÃO =====================

function _validateDimensions(metric: MetricDefinition, dims: string[]): void {
  const allowed = new Set(metric.dimensions.map((d) => d.name))
  for (const d of dims) {
    if (!allowed.has(d)) {
      throw new Error(
        `Dimensão '${d}' não está disponível para a métrica '${metric.metric}'. ` +
          `Disponíveis: ${Array.from(allowed).join(", ")}`
      )
    }
  }
}

function _validateFilters(metric: MetricDefinition, filters: DimensionFilter[]): void {
  const allowed = new Set(metric.dimensions.map((d) => d.name))
  for (const f of filters) {
    if (!allowed.has(f.field)) {
      throw new Error(
        `Filtro em '${f.field}' não está disponível para a métrica '${metric.metric}'. ` +
          `Permitidos: ${Array.from(allowed).join(", ")}`
      )
    }
  }
}

function _columnFor(metric: MetricDefinition, dimensionName: string): string {
  const dim = metric.dimensions.find((d) => d.name === dimensionName)
  if (!dim) throw new Error(`Dimensão não encontrada: ${dimensionName}`)
  return dim.column
}

// ===================== SQL ASSEMBLY =====================

function _quoteValue(v: string | number): string {
  if (typeof v === "number") return String(v)
  // escapar aspas simples
  return `'${String(v).replace(/'/g, "''")}'`
}

function _filterClause(
  metric: MetricDefinition,
  f: DimensionFilter
): string {
  const col = _columnFor(metric, f.field)
  if (f.op === "in" || f.op === "not_in") {
    const arr = Array.isArray(f.values) ? f.values : [f.values]
    const list = arr.map(_quoteValue).join(", ")
    return `${col} ${f.op === "in" ? "IN" : "NOT IN"} (${list})`
  }
  const v = Array.isArray(f.values) ? f.values[0] : f.values
  return `${col} ${f.op} ${_quoteValue(v)}`
}

function _buildSQL(
  metric: MetricDefinition,
  period: { start: string; end: string },
  filters: DimensionFilter[],
  dimensions: string[]
): string {
  const dateFilter =
    `AND ${metric.date_field} >= '${period.start}' ` +
    `AND ${metric.date_field} <= '${period.end}'`

  const dimensionFilters = filters.map((f) => `AND ${_filterClause(metric, f)}`).join(" ")

  let sql = metric.sql_template
    .replace(/\{\{date_filter\}\}/g, dateFilter)
    .replace(/\{\{dimension_filters\}\}/g, dimensionFilters)

  // Se cliente pediu breakdown por dimensões, adicionamos GROUP BY se ainda não existe no template
  if (dimensions.length > 0 && !/GROUP\s+BY/i.test(sql)) {
    const cols = dimensions.map((d) => _columnFor(metric, d)).join(", ")
    // Wrap como subquery pra evitar quebrar templates complexos
    sql = `SELECT ${cols}, sub.valor AS valor FROM (${sql}) AS sub GROUP BY ${cols}, sub.valor`
  }

  return sql
}

// ===================== EXECUÇÃO =====================

interface RawRow {
  valor: number
  [k: string]: string | number | null
}

async function _executeSQL(
  sql: string
): Promise<{ rows: RawRow[]; rows_scanned?: number }> {
  const supabase = getSupabaseAdmin()

  // Usamos `rpc('exec_sql', {sql})` que precisa ser criado no Supabase como função
  // helper, OU executamos via REST/SQL editor. Como simplificação inicial,
  // exigimos que o Supabase tenha uma função PL/pgSQL chamada `run_metric_sql`
  // (a ser criada em migration futura) que valida que o SQL começa com SELECT.
  //
  // Implementação alternativa enquanto isso: usar from() + manual query builder,
  // mas perderia flexibilidade dos templates. Para Fase 1, optamos pela rpc.

  const { data, error } = await supabase.rpc("run_metric_sql", { query_sql: sql })
  if (error) {
    throw new Error(`Supabase RPC erro: ${error.message}`)
  }
  return { rows: (data ?? []) as RawRow[] }
}

// ===================== ORQUESTRAÇÃO =====================

export async function executeMetric(
  req: MetricsQueryRequest
): Promise<MetricsQueryResponse> {
  const t0 = Date.now()

  const metric = getMetric(req.metric)
  if (!metric) {
    throw new Error(`Métrica desconhecida: ${req.metric}`)
  }
  if (!metric.supported_periods.includes(req.period)) {
    throw new Error(
      `Período '${req.period}' não suportado por '${req.metric}'. ` +
        `Suportados: ${metric.supported_periods.join(", ")}`
    )
  }
  const dims = req.dimensions ?? []
  const filters = req.filters ?? []
  _validateDimensions(metric, dims)
  _validateFilters(metric, filters)

  const period = resolvePeriod(req.period, req.start_date, req.end_date)
  const sql = _buildSQL(metric, period, filters, dims)
  const { rows } = await _executeSQL(sql)

  // Quando há breakdown, total é a soma dos valores
  // Quando não há, é o valor da única linha (ou 0)
  let total = 0
  let breakdown: MetricsQueryResponse["breakdown"]
  if (dims.length > 0) {
    breakdown = rows.map((r) => ({ ...r }))
    total = rows.reduce((sum, r) => sum + (Number(r.valor) || 0), 0)
  } else {
    total = Number(rows[0]?.valor ?? 0)
  }

  const out: MetricsQueryResponse = {
    metric: metric.metric,
    display_name: metric.display_name,
    unit: metric.unit,
    period,
    total,
    breakdown,
    query_metadata: { execution_ms: Date.now() - t0 },
  }

  // Comparação opcional (previous_period)
  if (req.comparison === "previous_period") {
    const prev = previousPeriod(period.start, period.end)
    const prevSql = _buildSQL(metric, prev, filters, [])
    const { rows: prevRows } = await _executeSQL(prevSql)
    const prevTotal = Number(prevRows[0]?.valor ?? 0)
    out.comparison = {
      previous_period: { ...prev, total: prevTotal },
      delta_absolute: total - prevTotal,
      delta_pct: prevTotal === 0 ? 0 : (total - prevTotal) / prevTotal,
    }
  }

  // Goal (se métrica tiver `goal` definido) — leitura simplificada
  // TODO Fase 2: buscar valor real da meta de uma tabela `metas`
  out.query_metadata.execution_ms = Date.now() - t0
  return out
}
