# scripts/

Pipelines offline e utilitários. Não rodam em Vercel (serverless tem disco efêmero) —
rodam localmente, em GitHub Actions ou em outro worker.

## `build_facts.py` — Pipeline de pré-processamento (spec §12.4)

Gera o **grão atômico canônico** em parquet + relatório de qualidade. Cada linha do
parquet é uma operação classificada via `api._lib.categorias.roteia()` e atribuída
contra o roster (`api._lib.roster`).

### Saída

| Arquivo | Conteúdo |
|---|---|
| `out/facts.parquet` | Grão atômico classificado (campo a campo do spec §12.1) |
| `out/facts_report.json` | Estatísticas: totais, breakdown por categoria/natureza, % atribuída, tipos_venda **não classificados** (devem ser nomeados no spec §4), distribuição mensal |

### Pré-requisitos

```bash
pip install -r requirements.txt        # pandas, pyarrow, asyncpg
export DATABASE_URL="postgresql://..."  # Connection string do Supabase (modo session)
```

A `DATABASE_URL` está em **Supabase Dashboard → Settings → Database → Connection string → URI**.
Use a versão "Session pooler" (porta 5432) ou "Direct connection" se preferir.

### Como rodar

```bash
python -m scripts.build_facts
```

Saída esperada:
```
→ Conectando no Postgres…
  4,231 linhas em 1.2s
→ Normalizando + classificando (pandas)…
  4,231 linhas classificadas em 0.4s
→ Gerando report…
→ Escrevendo outputs…
✓ Parquet escrito: out/facts.parquet (387.2 KB)
✓ Report escrito:  out/facts_report.json

✓ Pipeline concluído em 1.7s

=== Resumo ===
  Total: 4,231 ops · 23,148,392.18 montante
  Janela: 2025-07-01 → 2026-06-03
    Aquisicao    1,432 ops   12,304,210.00
    Renovacao    1,891 ops    8,234,182.18
    Ascensao       743 ops    2,610,000.00
    Outros         165 ops       0.00
  ⚠ 12 tipos_venda nao classificados (top 5):
    'Servico Avulso'  45x  ...
    ...
```

### O que o report.json valida

- **Total de receita** bate com o painel de Aquisição Global?
- **Atribuição em Aquisição** — % `nao_atribuida` (closer fora dos 4 do roster)
- **`tipos_venda` não classificados** — strings que caem em "Outros" e precisam ser nomeadas no spec §4 ou marcadas como inexistentes
- **Distribuição mensal** — confirma que o histórico vem de jul/2025 sem gaps

### Quando rodar

- **Sempre que adicionar / mudar regras em `api/_lib/categorias.py`** — pra verificar drift
- **Após backfill de dados antigos** — pra reclassificar com as regras atuais
- **Antes de auditoria CFO** — relatório quantifica a qualidade da classificação

### Roadmap

- [ ] `out/recortes/<grao>.json` pré-materializados (spec §12.4 — só se latência real-time virar problema)
- [ ] `out/painel/global.json` pré-materializado (idem)
- [ ] Subir parquet pra Supabase Storage automaticamente
- [ ] Cron via GitHub Actions diário
