/**
 * Tipos do payload de /api/v2/receita-live
 * Espelho de api/_fastapi/routes/receita.py (mantenha em sync).
 */

export interface ReceitaMesAtualKpi {
  mes: string
  total: number
  vendas_novas_n: number
  vendas_novas_total: number
  renovacoes_n: number
  renovacoes_total: number
  ingressos_n: number
  ingressos_total: number
  pct_meta_squad_total: number
  delta_meta: number
}

export interface ReceitaMesRow {
  mes: string
  vendas_novas_n: number
  vendas_novas_total: number
  renovacoes_n: number
  renovacoes_total: number
  ingressos_n: number
  ingressos_total: number
  total: number
}

export interface RankingCloserRow {
  closer: string
  n: number
  total: number
}

export interface BreakdownProdutoRow {
  produto: string
  n: number
  total: number
}

export interface ParserHealth {
  n: number
  nome_pct: number
  produto_pct: number
  montante_nonzero_pct: number
  receita_nonzero_pct: number
  zoho_deal_id_pct: number
  closer_slack_id_pct: number
}

export interface ReceitaLivePayload {
  now: string
  mes_atual: string
  janela: { inicio: string; fim: string; meses: string[] }
  meta_squad_total: number
  meta_squad_1: number
  meta_squad_2: number
  kpi_mes_atual: ReceitaMesAtualKpi
  historico_mensal: ReceitaMesRow[]
  ranking_closers_mes: RankingCloserRow[]
  breakdown_produto_mes: BreakdownProdutoRow[]
  parser_health: ParserHealth
  fontes: { vendas_novas: string; renovacoes: string; ingressos: string }
  warnings: string[]
  stats: {
    vendas_slack_total: number
    renovacoes_total: number
    ingressos_total: number
  }
}
