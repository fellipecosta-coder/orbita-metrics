# Chat Quality Test Harness

Suíte automatizada de teste de qualidade do chat /api/chat — sem precisar de tráfego real.

## Componentes

- **`questions.ts`** — 130 perguntas categorizadas em 10 categorias (number_simple, comparison, story_cause, listing_ranking, chart_worthy, alert_anomaly, qualitative, person_specific, continuity, ambiguous_edge)
- **`tool_mocks.ts`** — mocks determinísticos de cada tool real (get_metric, search_context, etc.) que retornam dados plausíveis. Mesmo input → mesma saída.
- **`executor.ts`** — Replica o flow de /api/chat: monta system prompt real (`buildSystemPrompt`) + tools reais (`lib/chat/tools`) e roda tool loop até `end_turn`. Salva resultados em JSON.
- **`judge.ts`** — Avalia cada resposta com outro LLM em 6 dimensões (1-5): quality, precision, humanization, engagement, hallucination_risk (inverso), added_value.
- **`extract_findings.ts`** — Detecta padrões problemáticos nos scores (TL;DR ausente, kind=text fallback, hallucination, etc.) → JSON estruturado.
- **`synthesize.ts`** — Gera relatório markdown com médias por dimensão, top issues, padrões agrupados.
- **`run.sh`** — Pipeline completo de uma iteração.

## Uso

```bash
# Roda 130 perguntas + judge + relatório (uma iteração completa)
bash scripts/chat_test/run.sh run1

# Smoke menor (10 perguntas)
bash scripts/chat_test/run.sh smoke --limit 10
```

## Loop iterativo

```bash
# Iteração 1
bash scripts/chat_test/run.sh i1
# Aplica fixes no system-prompt baseado em out/chat_test_i1_report.md
# Iteração 2 (re-valida)
bash scripts/chat_test/run.sh i2 --limit 60
```

Continuar até qualidade plateau (∀dim score ≥ 4.0).

## Limitações

- Tools são mocks. Precisão de dados reais não é testada — só formato, tom, raciocínio.
- Sem multi-turn extensivo (só 1-2 níveis de continuidade).
- Não exercita streaming SSE — usa modelo non-streaming pra simplicidade.
