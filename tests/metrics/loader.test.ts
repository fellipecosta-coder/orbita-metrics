// Unit tests do loader de métricas (lê arquivos YAML reais).

import { describe, it, expect } from "vitest"
import { listMetrics, getMetric, getAllMetrics, invalidateCache } from "@/lib/metrics/loader"

describe("metrics/loader", () => {
  it("lista as 10 métricas mínimas do PRD", () => {
    invalidateCache()
    const metrics = listMetrics()
    const ids = metrics.map((m) => m.metric)
    const expected = [
      "receita_total",
      "receita_vendas_novas",
      "receita_ascensoes",
      "receita_renovacoes",
      "taxa_no_show",
      "taxa_conversao_agendamento_venda",
      "ticket_medio_vendas_novas",
      "pipeline_aberto",
      "vendas_por_closer",
      "agendamentos_por_sdr",
      "meta_atingida_pct",
    ]
    for (const e of expected) {
      expect(ids).toContain(e)
    }
  })

  it("getMetric retorna definição completa", () => {
    const m = getMetric("receita_vendas_novas")
    expect(m).toBeDefined()
    expect(m?.sql_template).toContain("hub")
    expect(m?.indicator_type).toBe("lagging")
    expect(m?.default_filters).toContain("assinatura = 'Assinado'")
  })

  it("getMetric desconhecida → undefined", () => {
    expect(getMetric("nao_existe")).toBeUndefined()
  })

  it("toda métrica tem sql_template + date_field + unit", () => {
    const all = getAllMetrics()
    for (const m of all) {
      expect(m.sql_template, `${m.metric}.sql_template`).toBeTruthy()
      expect(m.date_field, `${m.metric}.date_field`).toBeTruthy()
      expect(m.unit, `${m.metric}.unit`).toMatch(/^(BRL|percentage|count|ratio|days)$/)
    }
  })

  it("métricas com goal não null têm campos required", () => {
    const all = getAllMetrics()
    for (const m of all) {
      if (m.goal && Object.keys(m.goal).length > 0) {
        expect(m.goal.comparison, `${m.metric}.goal.comparison`).toMatch(
          /^(greater_or_equal|less_or_equal|equal)$/
        )
      }
    }
  })
})
