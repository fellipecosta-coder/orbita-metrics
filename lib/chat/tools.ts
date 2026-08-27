// Tools no schema da Anthropic API (Claude). Compatível com `claude.messages.create({ tools })`.
//
// Fase 1 do PRD: `get_metric` + `briefing`.
// Fase 2-4 adicionará: `search_context`, `get_events`, `get_forecast`, `simulate_scenario`, `run_sql`.

import type { Anthropic } from "@anthropic-ai/sdk"
import { executeMetric } from "@/lib/metrics/engine"
import { listMetrics, getAllMetrics } from "@/lib/metrics/loader"
import { searchContext } from "@/lib/context/search"
import { queryEvents } from "@/lib/events/query"
import type { MetricsQueryRequest, PeriodKey } from "@/lib/metrics/types"
import type { ContextSearchRequest } from "@/lib/context/types"
import type { EventsQueryRequest } from "@/lib/events/types"

// =========================================================================
// SCHEMA DAS TOOLS (Anthropic API format)
// =========================================================================

export const tools: Anthropic.Tool[] = [
  {
    name: "get_metric",
    description:
      "Consulta o valor de uma métrica de negócio em um período, opcionalmente quebrado por dimensão. " +
      "Use para perguntas tipo 'quanto faturamos esse mês?', 'vendas por closer essa semana', " +
      "'comparar receita com semana passada'. " +
      "As métricas disponíveis são listadas no system prompt — não invente nomes.",
    input_schema: {
      type: "object" as const,
      required: ["metric", "period"],
      properties: {
        metric: {
          type: "string",
          description:
            "Nome interno da métrica (snake_case). Ex: 'receita_vendas_novas', 'taxa_no_show'. " +
            "Veja a lista de métricas no system prompt.",
        },
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "last_7_days",
            "last_14_days",
            "last_30_days",
            "this_week",
            "this_month",
            "this_quarter",
            "mtd",
            "qtd",
            "ytd",
            "custom",
          ],
          description: "Período pré-definido. Use 'custom' apenas se o diretor pedir datas específicas.",
        },
        start_date: { type: "string", description: "YYYY-MM-DD. Obrigatório se period=custom." },
        end_date: { type: "string", description: "YYYY-MM-DD. Obrigatório se period=custom." },
        dimensions: {
          type: "array",
          items: { type: "string" },
          description:
            "Quebra por dimensão. Ex: ['closer'] retorna ranking de closer. " +
            "Dimensões válidas dependem da métrica — listadas no YAML correspondente.",
        },
        filters: {
          type: "array",
          description:
            "Filtros adicionais. Cada filtro tem {field, op, values}. " +
            "op pode ser '=', '!=', 'in', 'not_in', '>', '>=', '<', '<='.",
          items: {
            type: "object",
            required: ["field", "op", "values"],
            properties: {
              field: { type: "string" },
              op: { type: "string" },
              values: {},
            },
          },
        },
        comparison: {
          type: "string",
          enum: ["previous_period", "previous_year", "none"],
          description:
            "Se quiser comparar contra período anterior. Default 'none'. " +
            "Use 'previous_period' pra comparar com a mesma janela imediatamente anterior.",
        },
      },
    },
  },
  {
    name: "list_metrics",
    description:
      "Lista todas as métricas disponíveis com seus nomes, descrições curtas e tipo (leading/lagging). " +
      "Use quando o diretor pergunta 'que métricas existem?' ou quando você precisa achar uma métrica relevante por descrição.",
    input_schema: {
      type: "object" as const,
      properties: {},
    },
  },
  {
    name: "search_context",
    description:
      "Busca em TODA a base de contexto comercial: playbooks, OKRs, decisões registradas, perfis de pessoas, " +
      "documentos de domínio, E TAMBÉM transcrições e anotações de reuniões internas (Aberturas/Fechamentos de Sprint, " +
      "Comitês Comerciais, Daily Forecasts, Daily Blitz, Sala de Guerra, Treinamentos — ~113 reuniões cobrindo " +
      "jun/2025 → mai/2026) e formulários de onboarding de SDR/Closer. " +
      "Use SEMPRE que o gestor mencionar algo discutido/decidido em reunião, contexto operacional anterior, " +
      "ou perguntar sobre histórico — ex: 'o que foi decidido na abertura de sprint da semana passada?', " +
      "'quem é o closer Y?', 'qual o playbook pra no-show?', 'quando definimos X?', " +
      "'que feedback Carol recebeu nos comitês?'. " +
      "Retorna trechos com path, excerpt (prefixado com [data · tipo] em reuniões), e metadata estruturada " +
      "(meeting_date, meeting_type, participants, related_people).",
    input_schema: {
      type: "object" as const,
      required: ["query"],
      properties: {
        query: {
          type: "string",
          description: "Termos de busca em português (FTS pg_tsvector PT-BR).",
        },
        type: {
          type: "string",
          enum: ["glossario", "okr", "playbook", "dominio", "decisao", "pessoas", "reuniao", "onboarding"],
          description:
            "Opcional. Filtra por tipo. Use 'reuniao' pra buscar só em transcrições/atas de reunião, " +
            "'onboarding' pra perfis de novos SDRs/Closers.",
        },
        meeting_type: {
          type: "string",
          enum: [
            "abertura_sprint", "fechamento_sprint", "comite_comercial",
            "daily_forecast_closers", "daily_blitz_sdrs", "daily_comercial",
            "sala_de_guerra", "treinamento_pre_vendas", "alinhamento_lideranca",
            "alinhamento_renovacao", "feedback_crm", "apresentacao_rotina",
            "gestao_projetos", "daily_ops", "aja_dados_com", "reuniao_ad_hoc",
            "onboarding_sdr", "onboarding_closer",
          ],
          description:
            "Opcional, só faz sentido com type=reuniao ou onboarding. Filtra por subtipo específico.",
        },
        related_person: {
          type: "string",
          description:
            "Opcional. Busca reuniões em que essa pessoa apareceu (nome completo, ex: 'Lívia Souza').",
        },
        date_from: {
          type: "string",
          description: "Opcional. YYYY-MM-DD. Reuniões a partir dessa data.",
        },
        date_to: {
          type: "string",
          description: "Opcional. YYYY-MM-DD. Reuniões até essa data.",
        },
        domain: {
          type: "string",
          enum: ["vendas", "marketing", "financeiro", "operacoes", "geral"],
          description: "Opcional. Filtra por área.",
        },
        related_metric: {
          type: "string",
          description:
            "Opcional. Boost +0.3 no score se o doc tem essa métrica em related_metrics.",
        },
        limit: {
          type: "integer",
          description: "Default 5, máximo 20.",
        },
      },
    },
  },
  {
    name: "get_events",
    description:
      "Lista eventos de negócio (campanhas, mudanças de preço, contratações, feriados, sprints) em um período. " +
      "Use para investigar causas de variação em métricas. Sempre comece consultando antes de cavar fundo nos dados — " +
      "se um spike coincide com uma campanha, é a explicação mais provável.",
    input_schema: {
      type: "object" as const,
      required: ["start_date", "end_date"],
      properties: {
        start_date: { type: "string", description: "YYYY-MM-DD" },
        end_date: { type: "string", description: "YYYY-MM-DD" },
        metric: {
          type: "string",
          description: "Opcional. Filtra eventos cuja metricas_afetadas inclui essa métrica.",
        },
        dominio: {
          type: "string",
          enum: ["vendas", "marketing", "financeiro", "operacoes", "rh", "tecnologia", "geral"],
        },
        tipo: {
          type: "string",
          enum: [
            "campanha",
            "contratacao",
            "demissao",
            "preco",
            "produto",
            "sistema",
            "externo",
            "reorg",
            "meta_change",
          ],
        },
        limit: { type: "integer", description: "Default 50, máximo 200." },
      },
    },
  },
  {
    name: "get_forecast",
    description:
      "Retorna projeção pré-computada de uma métrica (Prophet job, horizons 7/30/90d). " +
      "Disponível só para métricas com forecast_enabled=true. " +
      "Forecast é cenário, não certeza — sempre comunique intervalo de confiança 80%.",
    input_schema: {
      type: "object" as const,
      required: ["metric"],
      properties: {
        metric: { type: "string", description: "Nome da métrica." },
        horizon_days: {
          type: "integer",
          enum: [7, 30, 90],
          description: "Horizonte em dias. Default 30.",
        },
      },
    },
  },
  {
    name: "list_database_tables",
    description:
      "Lista TODAS as tabelas e views disponíveis no banco do projeto, com colunas e tipos. " +
      "Use sempre que o diretor pedir algo que possa estar em uma fonte que você ainda não " +
      "conhece. Cobre o universo inteiro de dados conectados — não só os indexados em " +
      "business_context_docs. Combine com `run_sql` pra extrair o que precisar.",
    input_schema: {
      type: "object" as const,
      properties: {
        schema: {
          type: "string",
          description: "Opcional. Default 'public'. Filtra por schema específico.",
        },
        name_like: {
          type: "string",
          description:
            "Opcional. Filtra por nome contendo essa substring (ex: 'vendas', 'agend'). " +
            "Use pra restringir quando souber o domínio.",
        },
      },
    },
  },
  {
    name: "run_sql",
    description:
      "Executa SQL Postgres (somente SELECT/WITH) contra QUALQUER tabela/view do projeto. " +
      "Não é fallback — é a ferramenta de propósito geral pra dados ad hoc. Use sempre que " +
      "o que o diretor pergunta envolver uma fonte que `get_metric` (métricas YAML), " +
      "`get_events` ou `search_context` não cobrem. Antes de inventar nome de tabela, " +
      "chame `list_database_tables` pra ver o que existe. " +
      "Timeout 10s, max payload 100 linhas — se precisar de mais, agregue.",
    input_schema: {
      type: "object" as const,
      required: ["sql", "justification"],
      properties: {
        sql: {
          type: "string",
          description:
            "Query Postgres válida (apenas SELECT/WITH). " +
            "Convenções obrigatórias pra receita: assinatura='Assinado' AND ano!=1899. " +
            "Sempre LIMIT 100 explícito. NUNCA INSERT/UPDATE/DELETE/DROP/ALTER/TRUNCATE.",
        },
        justification: {
          type: "string",
          description:
            "Breve: qual fonte/tabela você tá consultando e por quê. Vai pro log de telemetria.",
        },
      },
    },
  },
  {
    name: "compare_periods",
    description:
      "Compara mesma métrica em DOIS períodos. Use quando o gestor pergunta " +
      "'X vs Y' explicitamente, ou pra responder 'como tava em comparação com…'. " +
      "Atalho cirúrgico pra dois `get_metric` empilhados — retorna ambos + delta % e absoluto. " +
      "Se for apenas atual vs anterior (last_7_days vs prev 7d), prefira `get_metric` com " +
      "`comparison='previous_period'`. Use esta tool quando os períodos são distintos " +
      "(ex: this_month vs last_30_days, ou ytd vs previous_year).",
    input_schema: {
      type: "object" as const,
      required: ["metric", "period_a", "period_b"],
      properties: {
        metric: { type: "string", description: "Nome snake_case da métrica." },
        period_a: {
          type: "string",
          enum: [
            "today", "yesterday", "last_7_days", "last_14_days", "last_30_days",
            "this_week", "this_month", "this_quarter", "mtd", "qtd", "ytd",
          ],
          description: "Período A (atual / 'foco').",
        },
        period_b: {
          type: "string",
          enum: [
            "today", "yesterday", "last_7_days", "last_14_days", "last_30_days",
            "this_week", "this_month", "this_quarter", "mtd", "qtd", "ytd",
          ],
          description: "Período B (referência / comparação).",
        },
        dimensions: {
          type: "array",
          items: { type: "string" },
          description: "Quebra. Em compare_periods, retorna ambos os períodos lado-a-lado por dimensão.",
        },
      },
    },
  },
  {
    name: "detect_anomalies",
    description:
      "Varre métricas-chave da operação e flag o que está fora do padrão (>±20% vs 7d anteriores). " +
      "Use quando o gestor pergunta abertamente 'tem algo estranho hoje?', 'o que tá fora do normal?', " +
      "'me dá um diagnóstico rápido'. Não substitui briefing — complementa quando ele suspeita.",
    input_schema: {
      type: "object" as const,
      properties: {
        sensitivity: {
          type: "string",
          enum: ["low", "medium", "high"],
          description: "low = ±30% threshold, medium = ±20% (default), high = ±10%.",
        },
        metrics: {
          type: "array",
          items: { type: "string" },
          description:
            "Opcional. Lista de métricas pra verificar. Se omitido, usa default " +
            "(receita_vendas_novas, agendamentos_realizados, taxa_no_show, sqls_gerados).",
        },
      },
    },
  },
  {
    name: "create_event",
    description:
      "Registra um evento de negócio na timeline causal (ex: campanha ativa, SDR entrou de férias, " +
      "mudança de preço). Use quando o diretor mencionar algo relevante que aconteceu ou vai acontecer. " +
      "Eventos registrados aparecem no briefing diário e nas análises de causa-raiz futuras.",
    input_schema: {
      type: "object" as const,
      required: ["tipo", "dominio", "titulo", "data_inicio"],
      properties: {
        tipo: {
          type: "string",
          enum: ["campanha", "contratacao", "demissao", "preco", "produto", "sistema", "externo", "reorg", "meta_change"],
          description: "Tipo do evento.",
        },
        dominio: {
          type: "string",
          enum: ["vendas", "marketing", "financeiro", "operacoes", "rh", "tecnologia", "geral"],
        },
        titulo: { type: "string", description: "Título curto e descritivo." },
        data_inicio: { type: "string", description: "YYYY-MM-DD" },
        data_fim: { type: "string", description: "YYYY-MM-DD ou null se pontual." },
        descricao: { type: "string", description: "Contexto adicional livre." },
        metricas_afetadas: { type: "array", items: { type: "string" }, description: "Métricas impactadas." },
      },
    },
  },
  {
    name: "simulate_scenario",
    description:
      "Simula impacto de mudança em métrica líder sobre métrica de atraso. " +
      "Use SOMENTE se o diretor pedir explicitamente cenário what-if (ex: 'se reduzirmos no-show em 10%, quanto recupera de receita?'). " +
      "Implementação MVP é linear baseada em correlação histórica — NÃO é causal. " +
      "Sempre deixe claro na resposta que é cenário hipotético.",
    input_schema: {
      type: "object" as const,
      required: ["metric", "scenarios"],
      properties: {
        metric: {
          type: "string",
          description: "Métrica de atraso a projetar (ex: receita_vendas_novas).",
        },
        horizon_days: { type: "integer", description: "Default 30." },
        scenarios: {
          type: "array",
          description: "Lista de cenários — cada um muda uma métrica líder por delta_pct.",
          items: {
            type: "object",
            required: ["name", "input_metric", "delta_pct"],
            properties: {
              name: { type: "string" },
              input_metric: { type: "string" },
              delta_pct: { type: "number", description: "Ex: 0.10 = +10%" },
            },
          },
        },
      },
    },
  },
]

// =========================================================================
// EXECUTOR
// =========================================================================

export interface ToolExecutionResult {
  name: string
  input: unknown
  output?: unknown
  error?: string
  duration_ms: number
}

export async function executeTool(
  name: string,
  input: Record<string, unknown>
): Promise<ToolExecutionResult> {
  const t0 = Date.now()
  try {
    if (name === "get_metric") {
      const output = await executeMetric(input as unknown as MetricsQueryRequest)
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "list_metrics") {
      const output = { metrics: listMetrics() }
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "search_context") {
      const output = await searchContext(input as unknown as ContextSearchRequest)
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "get_events") {
      const output = await queryEvents(input as unknown as EventsQueryRequest)
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "get_forecast") {
      const { getForecast } = await import("@/lib/forecast/query")
      const i = input as { metric: string; horizon_days?: number }
      const output = await getForecast(i.metric, i.horizon_days ?? 30)
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "compare_periods") {
      const i = input as {
        metric: string
        period_a: PeriodKey
        period_b: PeriodKey
        dimensions?: string[]
      }
      const [resA, resB] = await Promise.all([
        executeMetric({ metric: i.metric, period: i.period_a, dimensions: i.dimensions }),
        executeMetric({ metric: i.metric, period: i.period_b, dimensions: i.dimensions }),
      ])
      const deltaAbs = resA.total - resB.total
      const deltaPct = resB.total !== 0 ? deltaAbs / resB.total : null
      const output = {
        metric: i.metric,
        display_name: resA.display_name,
        unit: resA.unit,
        period_a: { key: i.period_a, ...resA },
        period_b: { key: i.period_b, ...resB },
        delta_absolute: deltaAbs,
        delta_pct: deltaPct,
      }
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "detect_anomalies") {
      const i = input as { sensitivity?: "low" | "medium" | "high"; metrics?: string[] }
      const threshold = i.sensitivity === "low" ? 0.30 : i.sensitivity === "high" ? 0.10 : 0.20
      // Default: critical=true do contexto/metricas/. Filtra as que aceitam last_7_days.
      const target =
        i.metrics && i.metrics.length > 0
          ? i.metrics
          : getAllMetrics()
              .filter((m) => m.critical && m.supported_periods?.includes("last_7_days"))
              .map((m) => m.metric)
      const checked = await Promise.all(
        target.map(async (metricName) => {
          try {
            const r = await executeMetric({
              metric: metricName,
              period: "last_7_days",
              comparison: "previous_period",
            })
            return { metric: metricName, result: r as Awaited<ReturnType<typeof executeMetric>>, error: null as string | null }
          } catch (err) {
            return { metric: metricName, result: null, error: err instanceof Error ? err.message : "erro" }
          }
        })
      )
      const findings = checked
        .filter((c) => c.result !== null)
        .map((c) => {
          const r = c.result!
          const dPct = r.comparison?.delta_pct
          if (typeof dPct !== "number") return null
          if (Math.abs(dPct) < threshold) return null
          return {
            metric: c.metric,
            display_name: r.display_name,
            unit: r.unit,
            current: r.total,
            previous: r.comparison?.previous_period?.total,
            delta_pct: dPct,
            delta_absolute: r.comparison?.delta_absolute,
            direction: dPct > 0 ? "spike" : "drop",
            severity:
              Math.abs(dPct) > threshold * 2
                ? "high"
                : Math.abs(dPct) > threshold * 1.5
                  ? "medium"
                  : "low",
          }
        })
        .filter((f) => f !== null)

      const output = {
        threshold,
        sensitivity: i.sensitivity ?? "medium",
        metrics_checked: target.length,
        anomalies_found: findings.length,
        findings,
        errors: checked.filter((c) => c.error).map((c) => ({ metric: c.metric, error: c.error })),
      }
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "create_event") {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
      const resp = await fetch(`${baseUrl}/api/events/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      })
      const output = await resp.json()
      return {
        name, input, output, duration_ms: Date.now() - t0,
        ...(resp.ok ? {} : { error: output?.error ?? "create_event falhou" }),
      }
    }

    if (name === "simulate_scenario") {
      const { simulateScenario } = await import("@/lib/forecast/simulate")
      const output = await simulateScenario(
        input as unknown as Parameters<typeof simulateScenario>[0]
      )
      return { name, input, output, duration_ms: Date.now() - t0 }
    }

    if (name === "list_database_tables") {
      const i = input as { schema?: string; name_like?: string }
      const schema = i.schema ?? "public"
      const likeFilter = i.name_like
        ? ` AND t.table_name ILIKE '%${i.name_like.replace(/[';]/g, "")}%'`
        : ""
      const sql = `
        SELECT
          t.table_schema AS schema,
          t.table_name   AS name,
          t.table_type   AS kind,
          json_agg(
            json_build_object(
              'column', c.column_name,
              'type', c.data_type,
              'nullable', c.is_nullable = 'YES'
            ) ORDER BY c.ordinal_position
          ) AS columns
        FROM information_schema.tables t
        JOIN information_schema.columns c
          ON c.table_schema = t.table_schema AND c.table_name = t.table_name
        WHERE t.table_schema = '${schema.replace(/[';]/g, "")}'
          AND t.table_type IN ('BASE TABLE', 'VIEW')
          ${likeFilter}
        GROUP BY t.table_schema, t.table_name, t.table_type
        ORDER BY t.table_name
        LIMIT 200
      `
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
      const resp = await fetch(`${baseUrl}/api/sql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sql,
          justification: "Schema introspection via list_database_tables tool",
        }),
      })
      const output = await resp.json()
      return {
        name,
        input,
        output,
        duration_ms: Date.now() - t0,
        ...(resp.ok ? {} : { error: output?.error ?? "list_database_tables falhou" }),
      }
    }

    if (name === "run_sql") {
      const i = input as { sql: string; justification: string }
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
      const resp = await fetch(`${baseUrl}/api/sql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(i),
      })
      const output = await resp.json()
      return {
        name,
        input,
        output,
        duration_ms: Date.now() - t0,
        ...(resp.ok ? {} : { error: output?.error ?? "run_sql falhou" }),
      }
    }

    throw new Error(`Tool desconhecida: ${name}`)
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro inesperado"
    return { name, input, error: message, duration_ms: Date.now() - t0 }
  }
}
