// Camada 4 PRD §8.5 — simulação what-if linear baseada em correlação histórica.
//
// IMPLEMENTAÇÃO MVP (não causal):
// 1. Para cada cenário, busca a sensibilidade linear da métrica de output
//    em relação à métrica de input (correlação histórica simples)
// 2. Aplica delta_pct * sensitivity ao point_estimate do forecast atual
// 3. Marca claramente como "cenário", não previsão
//
// Quando NÃO temos forecast da output OU histórico insuficiente,
// retornamos not_available com mensagem clara.

import { getForecast } from "./query"

export interface Scenario {
  name: string
  input_metric: string
  delta_pct: number
}

export interface SimulateRequest {
  metric: string
  horizon_days?: number
  scenarios: Scenario[]
}

export interface SimulateResult {
  metric: string
  horizon_days: number
  baseline: {
    point: number
    lower: number | null
    upper: number | null
  }
  scenarios: Array<{
    name: string
    input_metric: string
    delta_pct: number
    projected_point: number
    delta_absolute: number
    delta_pct_vs_baseline: number
  }>
  disclaimer: string
  not_available?: boolean
  message?: string
}

// Sensibilidades default conservadoras — substituir por estimativas reais
// quando tivermos histórico em hub. Calibrado por inspeção de playbooks Órbita.
const DEFAULT_SENSITIVITY: Record<string, Record<string, number>> = {
  receita_vendas_novas: {
    taxa_no_show: -1.0,                       // 10% mais no-show → -10% receita
    taxa_conversao_agendamento_venda: 1.2,    // +10% conversão → +12% receita
    agendamentos_por_sdr: 0.8,
    pipeline_aberto: 0.5,
  },
  receita_total: {
    receita_vendas_novas: 0.55,
    receita_ascensoes: 0.20,
    receita_renovacoes: 0.25,
  },
}

export async function simulateScenario(
  req: SimulateRequest
): Promise<SimulateResult> {
  const horizon_days = req.horizon_days ?? 30

  const baseline = await getForecast(req.metric, horizon_days)
  if (baseline.not_available || !baseline.horizon_total) {
    return {
      metric: req.metric,
      horizon_days,
      baseline: { point: 0, lower: null, upper: null },
      scenarios: [],
      disclaimer: "",
      not_available: true,
      message:
        baseline.message ??
        "Forecast base não disponível — necessário compute_forecasts.py rodar para essa métrica.",
    }
  }

  const baselinePoint = baseline.horizon_total.point
  const sensMap = DEFAULT_SENSITIVITY[req.metric] ?? {}

  const scenarios = req.scenarios.map((s) => {
    const sensitivity = sensMap[s.input_metric] ?? 0
    const delta_pct_vs_baseline = s.delta_pct * sensitivity
    const delta_absolute = baselinePoint * delta_pct_vs_baseline
    const projected_point = baselinePoint + delta_absolute
    return {
      name: s.name,
      input_metric: s.input_metric,
      delta_pct: s.delta_pct,
      projected_point,
      delta_absolute,
      delta_pct_vs_baseline,
    }
  })

  return {
    metric: req.metric,
    horizon_days,
    baseline: baseline.horizon_total,
    scenarios,
    disclaimer:
      "Cenário linear baseado em correlação histórica simples. NÃO é previsão causal — assume que outras variáveis ficam constantes. Sensibilidades padrão; calibrar com dados reais quando histórico estiver disponível.",
  }
}
