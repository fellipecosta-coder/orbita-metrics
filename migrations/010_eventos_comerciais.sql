-- ============================================================================
-- 010 — Estende eventos_negocio.tipo + tabela pautas_comerciais
--
-- Acrescenta tipos focados em operação comercial diária:
--   - venda_top      → top venda(s) do dia (R$ destacado)
--   - oportunidade   → deal em negociação avançada
--   - pauta_qg       → discussão/proposta levantada em #qg-vendas
--   - meta_diaria    → meta atingida ou batida no dia
--   - alerta_pipe    → leads parados / risco de churn / pipe sujo
-- ============================================================================

-- 1. Expande o CHECK de tipo (Postgres não permite ALTER ADD em CHECK;
--    drop + recreate é o caminho)
ALTER TABLE eventos_negocio DROP CONSTRAINT IF EXISTS eventos_negocio_tipo_check;
ALTER TABLE eventos_negocio ADD CONSTRAINT eventos_negocio_tipo_check
  CHECK (tipo IN (
    'campanha', 'contratacao', 'demissao', 'preco', 'produto',
    'sistema', 'externo', 'reorg', 'meta_change',
    -- Novos (foco comercial):
    'venda_top', 'oportunidade', 'pauta_qg', 'meta_diaria', 'alerta_pipe'
  ));

COMMENT ON COLUMN eventos_negocio.tipo IS
  'campanha | contratacao | demissao | preco | produto | sistema | externo | reorg | meta_change | venda_top | oportunidade | pauta_qg | meta_diaria | alerta_pipe';

-- 2. Tabela pautas_comerciais (extraída do #qg-vendas — populada por job)
CREATE TABLE IF NOT EXISTS pautas_comerciais (
  id              SERIAL PRIMARY KEY,
  data            DATE NOT NULL,
  autor           TEXT,                                          -- nome do user no Slack
  canal           TEXT NOT NULL DEFAULT 'qg-vendas',
  thread_ts       TEXT,                                          -- Slack message ts (deduplicação)
  texto_resumo    TEXT NOT NULL,                                 -- 1-2 frases do que foi discutido
  texto_original  TEXT,                                          -- mensagem completa
  pessoas_mencionadas TEXT[],                                    -- @s
  metricas_mencionadas TEXT[],                                   -- ex: ['receita_vendas_novas']
  tags            TEXT[],                                        -- ['no-show', 'sprint', 'fechamento']
  importancia     INTEGER DEFAULT 1 CHECK (importancia BETWEEN 1 AND 5),
  link_slack      TEXT,
  criado_em       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pautas_data ON pautas_comerciais (data DESC);
CREATE INDEX IF NOT EXISTS idx_pautas_tags ON pautas_comerciais USING GIN (tags);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_pautas_thread ON pautas_comerciais (thread_ts) WHERE thread_ts IS NOT NULL;

COMMENT ON TABLE pautas_comerciais IS
  'Pautas / discussões / decisões propostas no #qg-vendas. Populada por job que parseia o dump do canal periodicamente.';

-- 3. Tabela vendas_recentes (resumo das últimas vendas — populada via Slack #novas-vendas ou Zoho)
CREATE TABLE IF NOT EXISTS vendas_recentes (
  id              SERIAL PRIMARY KEY,
  data_venda      DATE NOT NULL,
  nome_lead       TEXT NOT NULL,
  closer          TEXT,
  sdr             TEXT,
  produto         TEXT,                                          -- 'PDA Pro' | 'PDA Starter' | etc
  forma_pagamento TEXT,
  receita         NUMERIC,                                       -- entrada/cash
  montante        NUMERIC,                                       -- contrato total
  categoria       TEXT,                                          -- 'Semana' | 'Pipe Antigo' | 'Direto' | etc
  zoho_id         TEXT,                                          -- pra dedup
  origem          TEXT DEFAULT 'slack',                          -- 'slack' | 'zoho' | 'manual'
  criado_em       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendas_data ON vendas_recentes (data_venda DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_vendas_zoho ON vendas_recentes (zoho_id) WHERE zoho_id IS NOT NULL;

COMMENT ON TABLE vendas_recentes IS
  'Espelho leve das últimas vendas, alimentado pelo bot Slack #novas-vendas ou Zoho. Não substitui o Hub.';

-- ============================================================================
-- Seed inicial — 3 pautas exemplo de #qg-vendas (das nossas auditorias)
-- ============================================================================

INSERT INTO pautas_comerciais (data, autor, texto_resumo, texto_original, tags, importancia, metricas_mencionadas)
VALUES
  ('2026-05-10', 'RevOps', 'Auditoria detectou 21 reuniões fantasma Cal sem CRM, 10 sincronizadas via script', 'Cruzamento Cal.com x Slack x CRM revelou 21 reuniões só no Cal, 10 sincronizadas no Zoho via script.', ARRAY['cal-com','crm','sync','fantasmas'], 4, ARRAY['agendamentos_por_sdr','taxa_no_show']),
  ('2026-05-08', 'Rafael Tomé', 'Júlia Rocha vira Closer-only — meta redistribuída entre 5 closers', 'Transição de SDR híbrida para Closer 100%. Time fica com 5 closers ativos.', ARRAY['time','reorg','closer'], 5, ARRAY['vendas_por_closer']),
  ('2026-05-04', 'RevOps', '3 vendas em 04/05 não cadastradas no PDF semanal: Amanda Ferraz, Adriana Peixoto, Danielle Bastos (total R$85.800)', 'Pós-feriado: 3 vendas no Slack não cadastradas no PDF semanal.', ARRAY['vendas','auditoria','sync'], 4, ARRAY['receita_vendas_novas'])
ON CONFLICT DO NOTHING;
