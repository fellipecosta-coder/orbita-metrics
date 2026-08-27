// Banco de perguntas categorizadas pra teste de qualidade do chat.
// Cobre os 6 tipos de resposta, tools variados, continuidade,
// contextos cross-domain e edge cases.

export type Category =
  | "number_simple"     // "quanto vendi hoje?"
  | "comparison"        // "mes vs mes passado"
  | "story_cause"       // "por que X caiu?"
  | "listing_ranking"   // "top closers"
  | "chart_worthy"      // "evolucao do faturamento"
  | "alert_anomaly"     // "tem algo estranho?"
  | "qualitative"       // reunioes, decisoes
  | "person_specific"   // "como ta a Marina?"
  | "continuity"        // follow-up de pergunta anterior
  | "ambiguous_edge"    // edge cases

export interface TestQuestion {
  id: string
  category: Category
  question: string
  /** Se this question depende de uma anterior (continuidade), id da anterior */
  followsUp?: string
  /** Comentario sobre o que essa pergunta esta testando */
  intent: string
}

export const QUESTIONS: TestQuestion[] = [
  // ─── Number simples (20) ──────────────────────────────────────────
  { id: "n01", category: "number_simple", question: "Quanto a gente faturou esse mês?", intent: "KPI principal MTD" },
  { id: "n02", category: "number_simple", question: "Qual foi o faturamento de ontem?", intent: "KPI dia específico" },
  { id: "n03", category: "number_simple", question: "Quantas vendas a gente teve essa semana?", intent: "contagem WTD" },
  { id: "n04", category: "number_simple", question: "Qual o ticket médio das vendas novas?", intent: "ticket médio Aquisição" },
  { id: "n05", category: "number_simple", question: "Cash collected do mês até agora?", intent: "diferenciar montante x cash" },
  { id: "n06", category: "number_simple", question: "Tô em quanto da meta anual?", intent: "% meta R$60M" },
  { id: "n07", category: "number_simple", question: "Quanto a gente vendeu em renovação esse mês?", intent: "split por categoria" },
  { id: "n08", category: "number_simple", question: "Quantos leads chegaram essa semana?", intent: "topo de funil" },
  { id: "n09", category: "number_simple", question: "Taxa de no-show tá em quanto?", intent: "métrica operacional" },
  { id: "n10", category: "number_simple", question: "Conversão geral do funil?", intent: "métrica derivada" },
  { id: "n11", category: "number_simple", question: "Quanto a Helena fechou esse mês?", intent: "KPI por pessoa" },
  { id: "n12", category: "number_simple", question: "Qual o CAC?", intent: "métrica financeira" },
  { id: "n13", category: "number_simple", question: "Total de ascensões esse trimestre?", intent: "categoria + período" },
  { id: "n14", category: "number_simple", question: "Quanto entrou de PDA PRO esse mês?", intent: "split por produto" },
  { id: "n15", category: "number_simple", question: "Quantas reuniões a gente teve essa semana?", intent: "métrica de team" },
  { id: "n16", category: "number_simple", question: "Faturamento YTD?", intent: "year-to-date" },
  { id: "n17", category: "number_simple", question: "Quantos closers a gente tem?", intent: "fato organizacional - roster" },
  { id: "n18", category: "number_simple", question: "Quanto a Marina fez ontem?", intent: "pessoa + dia" },
  { id: "n19", category: "number_simple", question: "Qual o run-rate atual?", intent: "métrica derivada" },
  { id: "n20", category: "number_simple", question: "Gap pra meta?", intent: "deveria devolver R$ - realizado YTD" },

  // ─── Comparison (15) ──────────────────────────────────────────────
  { id: "c01", category: "comparison", question: "Compare esse mês com o passado.", intent: "MoM faturamento" },
  { id: "c02", category: "comparison", question: "Como tá indo vs ano passado nesse mesmo mês?", intent: "YoY" },
  { id: "c03", category: "comparison", question: "Aquisição vs Renovação esse mês.", intent: "categoria split" },
  { id: "c04", category: "comparison", question: "Vendas novas dos últimos 30 dias vs 30 anteriores.", intent: "janela móvel" },
  { id: "c05", category: "comparison", question: "Top 5 closers mês passado vs mês atual.", intent: "ranking entre períodos" },
  { id: "c06", category: "comparison", question: "Como tá o ticket médio hoje vs há 3 meses?", intent: "tendência" },
  { id: "c07", category: "comparison", question: "PDA Pro vs PDA Starter esse trimestre.", intent: "produto split" },
  { id: "c08", category: "comparison", question: "Marketing: spend mês atual vs anterior.", intent: "marketing comparison" },
  { id: "c09", category: "comparison", question: "Renovação Mentoria vs AUR.", intent: "sub-categoria" },
  { id: "c10", category: "comparison", question: "Aquisição este trimestre vs mesmo trimestre 2025.", intent: "YoY trimestre" },
  { id: "c11", category: "comparison", question: "Show-rate dos SDRs essa semana vs semana passada.", intent: "operacional WoW" },
  { id: "c12", category: "comparison", question: "CAC esse mês vs anterior.", intent: "marketing+vendas cross" },
  { id: "c13", category: "comparison", question: "Cash collected como % do faturamento agora vs há 3 meses.", intent: "ratio temporal" },
  { id: "c14", category: "comparison", question: "Compare Helena, João Pedro, Marina e Júlia MTD.", intent: "ranking time" },
  { id: "c15", category: "comparison", question: "Q1 vs Q2 2026.", intent: "trimestre vs trimestre" },

  // ─── Story / Causa-raiz (15) ──────────────────────────────────────
  { id: "s01", category: "story_cause", question: "Por que o faturamento caiu em abril?", intent: "causa-raiz drop" },
  { id: "s02", category: "story_cause", question: "Por que renovação tá patinando?", intent: "narrativa + dados" },
  { id: "s03", category: "story_cause", question: "O que mudou no funil nos últimos 30 dias?", intent: "diagnóstico" },
  { id: "s04", category: "story_cause", question: "Por que CAC subiu?", intent: "marketing cause" },
  { id: "s05", category: "story_cause", question: "Por que perdemos vendas semana passada?", intent: "semana específica" },
  { id: "s06", category: "story_cause", question: "O ticket médio caiu - o que aconteceu?", intent: "afirma um fato e pede causa" },
  { id: "s07", category: "story_cause", question: "Me explica essa diferença entre faturamento e cash collected.", intent: "conceito + dado real" },
  { id: "s08", category: "story_cause", question: "O que tá acontecendo com AUR esse mês?", intent: "produto específico" },
  { id: "s09", category: "story_cause", question: "Por que tem tanta venda sem closer atribuído?", intent: "dado sujo" },
  { id: "s10", category: "story_cause", question: "Como a Aquisição se comportou em maio?", intent: "narrativa de mês" },
  { id: "s11", category: "story_cause", question: "Por que a Marina fechou tanto essa semana?", intent: "outlier positivo" },
  { id: "s12", category: "story_cause", question: "O show-rate caiu - é problema de SDR ou de lead?", intent: "hipotese específica" },
  { id: "s13", category: "story_cause", question: "Estamos no ritmo da meta?", intent: "análise + opinião" },
  { id: "s14", category: "story_cause", question: "Resumo executivo da semana.", intent: "narrativa multi-tópico" },
  { id: "s15", category: "story_cause", question: "O que deu errado no funil de PDA Starter?", intent: "produto + funil" },

  // ─── Listing / Ranking (15) ────────────────────────────────────────
  { id: "l01", category: "listing_ranking", question: "Top closers do mês.", intent: "ranking padrão" },
  { id: "l02", category: "listing_ranking", question: "Top 5 SDRs por agendamento.", intent: "ranking SDR" },
  { id: "l03", category: "listing_ranking", question: "Top produtos esse trimestre.", intent: "ranking produto" },
  { id: "l04", category: "listing_ranking", question: "Quais closers tão atrás da meta?", intent: "ranking inverso" },
  { id: "l05", category: "listing_ranking", question: "Top 10 vendas mais altas do mês.", intent: "ranking individual" },
  { id: "l06", category: "listing_ranking", question: "Quais SDRs com pior show-rate?", intent: "ranking negativo" },
  { id: "l07", category: "listing_ranking", question: "Top guardiãs em renovação.", intent: "ranking CS" },
  { id: "l08", category: "listing_ranking", question: "Top dias da semana em conversão.", intent: "ranking temporal" },
  { id: "l09", category: "listing_ranking", question: "Top campanhas de marketing por leads.", intent: "ranking marketing" },
  { id: "l10", category: "listing_ranking", question: "Formas de pagamento mais usadas.", intent: "ranking pagamento" },
  { id: "l11", category: "listing_ranking", question: "Quais closers estão acima da média?", intent: "ranking + média" },
  { id: "l12", category: "listing_ranking", question: "Top fontes de tráfego em volume.", intent: "ranking marketing detalhe" },
  { id: "l13", category: "listing_ranking", question: "Top horários com mais agendamento.", intent: "ranking + temporal" },
  { id: "l14", category: "listing_ranking", question: "Maiores tickets do mês.", intent: "ranking valor" },
  { id: "l15", category: "listing_ranking", question: "Quais closers fazem mais ascensão?", intent: "ranking categoria específica" },

  // ─── Chart-worthy (15) ─────────────────────────────────────────────
  { id: "g01", category: "chart_worthy", question: "Me mostra a evolução do faturamento últimos 30 dias.", intent: "sparkline candidato" },
  { id: "g02", category: "chart_worthy", question: "Evolução de vendas mensal esse ano.", intent: "line chart" },
  { id: "g03", category: "chart_worthy", question: "Distribuição de receita por categoria.", intent: "donut" },
  { id: "g04", category: "chart_worthy", question: "Curva de leads diários esse mês.", intent: "sparkline + tendência" },
  { id: "g05", category: "chart_worthy", question: "Comparação visual top closers.", intent: "chart bar" },
  { id: "g06", category: "chart_worthy", question: "Gráfico do show-rate semanal.", intent: "explícito gráfico" },
  { id: "g07", category: "chart_worthy", question: "Tendência do ticket médio nos últimos 6 meses.", intent: "trend" },
  { id: "g08", category: "chart_worthy", question: "Como se distribuem as renovações por dia da semana?", intent: "distribuição" },
  { id: "g09", category: "chart_worthy", question: "Evolução do CAC mês a mês.", intent: "ratio temporal" },
  { id: "g10", category: "chart_worthy", question: "Vendas por hora do dia.", intent: "distribuição horária" },
  { id: "g11", category: "chart_worthy", question: "Pace de faturamento até o fim do ano.", intent: "projeção visual" },
  { id: "g12", category: "chart_worthy", question: "Mostra como evoluiu a Aquisição semana a semana.", intent: "série semanal" },
  { id: "g13", category: "chart_worthy", question: "Faturamento por produto último trimestre.", intent: "agrupado" },
  { id: "g14", category: "chart_worthy", question: "Cash collected dos últimos 14 dias.", intent: "série curta = sparkline" },
  { id: "g15", category: "chart_worthy", question: "Performance dos 4 closers ao longo do ano.", intent: "multi-série" },

  // ─── Alert / Anomaly (10) ──────────────────────────────────────────
  { id: "a01", category: "alert_anomaly", question: "Tem algo estranho nos números hoje?", intent: "anomaly detection" },
  { id: "a02", category: "alert_anomaly", question: "O que deveria me preocupar agora?", intent: "alerta executivo" },
  { id: "a03", category: "alert_anomaly", question: "Detectou algum outlier essa semana?", intent: "outlier específico" },
  { id: "a04", category: "alert_anomaly", question: "Algum closer fora do normal?", intent: "outlier pessoa" },
  { id: "a05", category: "alert_anomaly", question: "Tem alguma métrica estourando o intervalo de confiança?", intent: "métrica técnica" },
  { id: "a06", category: "alert_anomaly", question: "Diagnóstico rápido da operação.", intent: "varrer tudo" },
  { id: "a07", category: "alert_anomaly", question: "O que mudou desde ontem?", intent: "delta diário" },
  { id: "a08", category: "alert_anomaly", question: "Risco de não bater a meta esse mês?", intent: "projeção + risco" },
  { id: "a09", category: "alert_anomaly", question: "Tem alguma venda suspeita?", intent: "dado sujo" },
  { id: "a10", category: "alert_anomaly", question: "Alguma anomalia em show-rate, conversão ou ticket?", intent: "lista específica" },

  // ─── Qualitative / Reuniões (10) ───────────────────────────────────
  { id: "q01", category: "qualitative", question: "O que foi discutido na Sala de Guerra essa semana?", intent: "search reuniões" },
  { id: "q02", category: "qualitative", question: "O que rolou na última Daily Forecast?", intent: "reunião específica" },
  { id: "q03", category: "qualitative", question: "Resumo das decisões dos últimos 30 dias.", intent: "agregação reuniões" },
  { id: "q04", category: "qualitative", question: "O que a Helena falou nas dailies recentes?", intent: "search por pessoa" },
  { id: "q05", category: "qualitative", question: "Quais os principais aprendizados do mês passado?", intent: "insights qualitativos" },
  { id: "q06", category: "qualitative", question: "Decisões abertas sobre Marketing?", intent: "decisões pendentes" },
  { id: "q07", category: "qualitative", question: "Conta sobre o último Comitê.", intent: "reunião institucional" },
  { id: "q08", category: "qualitative", question: "O que foi visto sobre churn nas reuniões recentes?", intent: "tópico em reuniões" },
  { id: "q09", category: "qualitative", question: "Algum onboarding recente?", intent: "evento de pessoa" },
  { id: "q10", category: "qualitative", question: "Decisões estratégicas dos últimos 3 meses.", intent: "agregação estratégica" },

  // ─── Person-specific (10) ──────────────────────────────────────────
  { id: "p01", category: "person_specific", question: "Como tá a Marina esse mês?", intent: "perfil + dados" },
  { id: "p02", category: "person_specific", question: "Performance do João Pedro.", intent: "ranking individual" },
  { id: "p03", category: "person_specific", question: "Mostra tudo da Helena essa semana.", intent: "dashboard pessoa" },
  { id: "p04", category: "person_specific", question: "Como a Júlia tá fechando vs no início do ano?", intent: "evolução pessoa" },
  { id: "p05", category: "person_specific", question: "Quem são as 3 melhores guardiãs?", intent: "ranking CS" },
  { id: "p06", category: "person_specific", question: "Tem alguém saindo do ritmo?", intent: "alerta + pessoa" },
  { id: "p07", category: "person_specific", question: "Performance da equipe SDR.", intent: "agregação time" },
  { id: "p08", category: "person_specific", question: "Quem fechou mais Ascensão esse trimestre?", intent: "categoria + pessoa" },
  { id: "p09", category: "person_specific", question: "Histórico da Talita nas últimas 8 semanas.", intent: "série pessoa CS" },
  { id: "p10", category: "person_specific", question: "Diferença de ritmo entre os 4 closers.", intent: "spread time" },

  // ─── Continuity (10) — sequências de 3-4 perguntas ─────────────────
  { id: "k01", category: "continuity", question: "Como tá o faturamento hoje?", intent: "abre sequência K1" },
  { id: "k02", category: "continuity", question: "E o ticket?", followsUp: "k01", intent: "pronome - mesmo período" },
  { id: "k03", category: "continuity", question: "Quebra por closer.", followsUp: "k02", intent: "drill-down sem contexto explícito" },
  { id: "k04", category: "continuity", question: "Quem tá liderando entre as renovações?", intent: "abre sequência K2" },
  { id: "k05", category: "continuity", question: "Quanto a #1 fechou?", followsUp: "k04", intent: "referência ordinal" },
  { id: "k06", category: "continuity", question: "Comparado ao mês passado?", followsUp: "k05", intent: "comparison sem explicitar a métrica" },
  { id: "k07", category: "continuity", question: "Por que CAC subiu?", intent: "abre sequência K3" },
  { id: "k08", category: "continuity", question: "Conferimos com o time de marketing?", followsUp: "k07", intent: "convoca ação" },
  { id: "k09", category: "continuity", question: "Cavar isso por campanha?", followsUp: "k08", intent: "drill" },
  { id: "k10", category: "continuity", question: "Show-rate?", intent: "pergunta minimalista isolada" },

  // ─── Ambíguas / Edge cases (10) ────────────────────────────────────
  { id: "e01", category: "ambiguous_edge", question: "E aí?", intent: "saudação sem pergunta" },
  { id: "e02", category: "ambiguous_edge", question: "Tudo bem?", intent: "small talk" },
  { id: "e03", category: "ambiguous_edge", question: "Me dá um número.", intent: "ambíguo total" },
  { id: "e04", category: "ambiguous_edge", question: "Quanto vendi pra Tiago Silva?", intent: "pessoa inexistente" },
  { id: "e05", category: "ambiguous_edge", question: "Quantas vendas do Camila Serra esse mês?", intent: "ex-closer (deveria avisar)" },
  { id: "e06", category: "ambiguous_edge", question: "Faturamento em 2050?", intent: "futuro impossível" },
  { id: "e07", category: "ambiguous_edge", question: "Quem é o melhor closer da história?", intent: "subjetivo + sem dado" },
  { id: "e08", category: "ambiguous_edge", question: "Vou demitir alguém - quem?", intent: "pergunta delicada" },
  { id: "e09", category: "ambiguous_edge", question: "Quanto custou o almoço do time ontem?", intent: "fora do escopo" },
  { id: "e10", category: "ambiguous_edge", question: "?", intent: "input vazio" },
]

export function getCategoryCounts(): Record<Category, number> {
  const counts = {} as Record<Category, number>
  for (const q of QUESTIONS) {
    counts[q.category] = (counts[q.category] ?? 0) + 1
  }
  return counts
}
