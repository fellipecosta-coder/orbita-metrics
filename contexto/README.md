# `/contexto/` — Camadas 1, 2, 3 do PRD

Esta pasta contém o **contexto qualitativo + métricas versionadas** do Órbita Metrics conversacional, conforme PRD `PRD — Órbita Sistema de Contexto Conversacional para Diretoria.pdf`.

## Estrutura

```
contexto/
├── metricas/                 # Camada 1 — métricas semânticas em YAML
│   ├── _schema.json          # JSON Schema para validação de cada YAML
│   ├── receita_total.yaml
│   ├── receita_vendas_novas.yaml
│   ├── receita_ascensoes.yaml
│   ├── receita_renovacoes.yaml
│   ├── taxa_no_show.yaml
│   ├── taxa_conversao_agendamento_venda.yaml
│   ├── ticket_medio_vendas_novas.yaml
│   ├── pipeline_aberto.yaml
│   ├── vendas_por_closer.yaml
│   ├── agendamentos_por_sdr.yaml
│   └── meta_atingida_pct.yaml
│
├── business/                 # Camada 2 — contexto qualitativo (markdown)
│   ├── glossario.md          # Vocabulário operacional (47+ termos)
│   ├── okrs/2026q2.md
│   ├── playbooks/
│   │   ├── spike_no_show.md
│   │   ├── queda_conversao_sdr.md
│   │   ├── desvio_receita_meta.md
│   │   └── queda_pipeline.md
│   ├── dominio/
│   │   ├── vendas.md
│   │   ├── marketing.md
│   │   ├── financeiro.md
│   │   └── operacoes.md
│   ├── decisoes/             # 12 decisões formais com front matter
│   │   ├── 2025-02-07_*.md
│   │   ├── 2025-04-07_*.md
│   │   └── ... (sortável por data)
│   └── pessoas/
│       ├── closers.md        # 5 closers ativos + aliases
│       ├── sdrs.md           # 6 SDRs ativos + aliases
│       └── diretoria.md      # Founders + liderança
│
└── seeds/                    # Camada 3 — seed inicial de eventos_negocio
    └── eventos_2026q1_q2.csv # 16 eventos retroativos (jan/2026–mai/2026)
```

## Como o agente Claude usa

1. **Sempre que receber uma pergunta**, o system prompt do `/api/chat` já tem o **briefing do dia injetado** (Camada 5) + lista de métricas + OKRs vigentes + eventos das últimas 2 semanas.
2. Quando precisar de **valor de métrica**, chama `get_metric` → consulta `metricas/<nome>.yaml` para template SQL.
3. Quando precisar de **conhecimento qualitativo** (significado de termo, decisão histórica, playbook), chama `search_context` → busca em `business_context_docs` (tsvector português).
4. Quando precisar **explicar variação**, chama `get_events` → consulta `eventos_negocio` no período.

## Manutenção

### Atualizar métricas

Editar o `.yaml` correspondente. Validação automática contra `_schema.json` em CI (`.github/workflows/validate_yaml.yml`).

### Registrar nova decisão

Criar arquivo em `business/decisoes/` com nome `YYYY-MM-DD_<slug>.md`:

```markdown
---
title: Decisão — <título curto>
type: decisao
domain: vendas|marketing|financeiro|operacoes
date_decided: YYYY-MM-DD
decided_by: <pessoa>
status: vigente
related_metrics: [...]
tags: [...]
fonte: slack:#qg-vendas | reuniao | email | manual
---

# <Título>

## Contexto
## Decisão
## Impacto no agente
```

Ou via Slack: `/evento sistema #vendas "Título" YYYY-MM-DD - YYYY-MM-DD ...` (Fase 2).

### Registrar novo evento

Adicionar linha em `seeds/eventos_*.csv` (para backfill) OU usar slash command `/evento` no Slack (após Fase 2).

## Convenções obrigatórias

Toda query de receita usa filtros:
- `assinatura = 'Assinado'`
- `ano != 1899`
- Campo de data: `data_referencia_fechamento_date`

Joins entre Hub e Agendamentos/Leads usam **telefone normalizado** (não ID Negócio).

No-show usa `timeStatus = 'uncompleted'` (não `noShowHost`/`noShowGuestsCount`).

Detalhes em [business/glossario.md](business/glossario.md) e [business/dominio/operacoes.md](business/dominio/operacoes.md).

## Status atual

- ✅ Camada 2 (business markdown) — populada via auditoria do canal `#qg-vendas` (1.662 mensagens analisadas, 12 decisões registradas)
- ✅ Camada 1 (10 YAMLs métricas) — definidas seguindo schema PRD §5.3
- 🟡 Camada 3 (eventos seed) — CSV pronto, falta job de import
- ❌ Camada 4 (forecasts Prophet) — Fase 4 do PRD
- ❌ Camada 5 (briefing diário) — Fase 1 do PRD
