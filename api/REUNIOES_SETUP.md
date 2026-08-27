# Reuniões TL;DV → Supabase → aja_metrics

Pipeline completo pra registrar histórico de calls do time e consumir insights
direto no dashboard.

## Arquitetura

```
TL;DV (webhook)
   │
   ▼
api/tldv_webhook.py  (Vercel handler)
   │
   ▼
api/services/tldv_service.py
   ├──► Supabase (persist_meeting → reunioes + reunioes_pontos)
   └──► Slack    (notificação tradicional)

aja_metrics frontend
   └──► app/(protected)/reunioes/  (server components + supabase/server.ts)
```

## 1. Schema (Supabase)

Migration: `zoho_slack_alerts/api/supabase/migrations/009_reunioes.sql`

Aplica:
```bash
cd /Users/usuarioaja0032/Documents/zoho_slack_alerts/api
supabase db push                 # ou cole no SQL Editor do dashboard
```

Tabelas criadas:
- **`reunioes`** — 1 linha por call. Metadata + `transcript jsonb` + `raw_payload jsonb`.
  FK lógica em `closer_sdr_id` resolvido por trigger via `resolver_usuario_id`.
- **`reunioes_pontos`** — 1 linha por highlight. Categoria classificada
  (`perfil`/`dores`/`financeiro`/`resultado`/`action`/`outros`).
  Trigger atualiza `reunioes.total_pontos` automaticamente.

## 2. Env vars (Vercel)

Adicionar no projeto **orbita-metrics**:

| Var                          | Descrição                                          |
|------------------------------|----------------------------------------------------|
| `TLDV_API_KEY`               | API key TL;DV (já existente)                       |
| `TLDV_SLACK_WEBHOOK_URL`     | Webhook Slack pra notificações (já existente)      |
| `SUPABASE_URL`               | `https://<project>.supabase.co`                    |
| `SUPABASE_SERVICE_ROLE_KEY`  | service_role key (bypassa RLS — só backend)        |

Para o frontend (Next.js), as vars `NEXT_PUBLIC_SUPABASE_URL` e
`NEXT_PUBLIC_SUPABASE_ANON_KEY` já estão configuradas no `lib/supabase/server.ts`.

## 3. Webhook TL;DV

URL pública: `https://<vercel-url>/api/tldv_webhook`

No painel do TL;DV (Workspace → Integrations → Webhooks), garantir que dispara:
- `MeetingReady` — cria a reunião no DB + manda Slack
- `TranscriptReady` — atualiza com transcript + Slack

Ambos eventos são idempotentes (upsert por meeting ID).

## 4. Backfill de calls antigas

```bash
cd /Users/usuarioaja0032/Documents/orbita-metrics
export TLDV_API_KEY=…
export SUPABASE_URL=…
export SUPABASE_SERVICE_ROLE_KEY=…

# 50 calls mais recentes
python -m api._backfill_reunioes

# 200 calls
python -m api._backfill_reunioes --limit 200

# Calls a partir de uma data
python -m api._backfill_reunioes --since 2026-01-01 --limit 500
```

Roda quantas vezes precisar — é idempotente (upsert por PK).

## 5. Frontend

Rotas adicionadas:
- `/reunioes` — lista filtrável (closer/SDR, cliente, intervalo de datas)
- `/reunioes/[id]` — detalhe com pontos categorizados + transcript completo

Adicionado também ao menu lateral do `(protected)/layout.tsx`.

## 6. Resilência

- Falha do Supabase **não derruba o webhook** — `_safe_persist()` faz log + segue
  pro Slack. Isso garante que o time continua sendo notificado mesmo se o DB
  estiver down.
- Highlights/transcripts são opcionais — se TL;DV API falhar pra um deles, a
  reunião ainda é gravada com o que tiver disponível.
- Re-processar uma call: basta o webhook (ou backfill) rodar de novo. O DELETE
  em `reunioes_pontos` só acontece quando temos highlights novos — não zera
  pontos de calls antigas em caso de falha.

## 7. Queries úteis pra insights

```sql
-- Top dores mencionadas no último mês
SELECT topico, COUNT(*) AS frequencia
FROM reunioes_pontos p
JOIN reunioes r ON r.id = p.reuniao_id
WHERE p.categoria = 'dores'
  AND r.data_reuniao >= now() - interval '30 days'
GROUP BY topico
ORDER BY frequencia DESC
LIMIT 20;

-- Calls de um closer específico
SELECT r.data_reuniao, r.cliente_nome, r.duracao_seg, r.total_pontos
FROM reunioes r
WHERE r.closer_sdr_id = (SELECT id FROM usuarios WHERE nome = 'Marina Rocha')
ORDER BY r.data_reuniao DESC;

-- Pontos de uma reunião agrupados
SELECT categoria, COUNT(*) AS pontos
FROM reunioes_pontos
WHERE reuniao_id = '<tldv-meeting-id>'
GROUP BY categoria
ORDER BY pontos DESC;
```
