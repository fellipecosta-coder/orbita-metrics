-- ============================================================================
-- Relaxa CHECK constraints rígidos em vendas/leads/agendamentos/perdidos.
--
-- Motivo: a planilha unificada (single source of truth) tem variações que
-- não passam nos CHECKs originais (ex: "Sessão Signature" sem acento,
-- "Harmonização corporal" não previsto, etc).
--
-- Estratégia: dropar os checks que limitam campos textuais soft (formacao,
-- como_atende_hoje, faturamento, etc) — esses campos são informativos e
-- vêm do form do lead, não da operação. Manter checks em campos críticos
-- pra integridade (forma_pagamento, produto, funil) que ainda têm
-- normalizador robusto no script de sync.
-- ============================================================================

-- VENDAS
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_como_atende_hoje_check;
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_faturamento_check;
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_formacao_check;
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_onde_conheceu_check;
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_quantos_ml_check;
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_tempo_atuacao_check;
ALTER TABLE vendas DROP CONSTRAINT IF EXISTS vendas_tempo_conhece_pati_check;
-- Mantém: vendas_produto_check, vendas_forma_pagamento_check, vendas_funil_check,
-- vendas_qualificacao_marketing_check (críticos pra rankings)

-- AGENDAMENTOS — schema próprio com defaults, sem muitos checks
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_como_atende_hoje_check;
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_faturamento_check;
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_formacao_check;
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_onde_conheceu_check;
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_quantos_ml_check;
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_tempo_atuacao_check;
ALTER TABLE agendamentos DROP CONSTRAINT IF EXISTS agendamentos_tempo_conhece_pati_check;

-- LEADS
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_como_atende_hoje_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_faturamento_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_formacao_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_onde_conheceu_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_quantos_ml_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_tempo_atuacao_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_tempo_conhece_pati_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_melhor_periodo_contato_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_melhor_forma_contato_check;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_investe_trafego_pago_check;

-- PERDIDOS
ALTER TABLE perdidos DROP CONSTRAINT IF EXISTS perdidos_score_lead_check;
ALTER TABLE perdidos DROP CONSTRAINT IF EXISTS perdidos_funil_check;
ALTER TABLE perdidos DROP CONSTRAINT IF EXISTS perdidos_motivo_perda_check;
ALTER TABLE perdidos DROP CONSTRAINT IF EXISTS perdidos_estagio_check;

-- Também tornar NOT NULL → NULL pra colunas que vêm vazias da planilha
ALTER TABLE vendas ALTER COLUMN data_entrada DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN qualificacao_marketing DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN funil DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN formacao DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN como_atende_hoje DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN faturamento DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN tempo_atuacao DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN quantos_ml DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN tempo_conhece_pati DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN onde_conheceu DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN closer DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN sdr DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN closer_id DROP NOT NULL;
ALTER TABLE vendas ALTER COLUMN sdr_id DROP NOT NULL;

ALTER TABLE agendamentos ALTER COLUMN comparecimento DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN funil DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN status DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN qualificacao_marketing DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN formacao DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN como_atende_hoje DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN faturamento DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN tempo_atuacao DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN quantos_ml DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN tempo_conhece_pati DROP NOT NULL;
ALTER TABLE agendamentos ALTER COLUMN onde_conheceu DROP NOT NULL;

ALTER TABLE leads ALTER COLUMN score_lead DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN funil DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN nome DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN formacao DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN como_atende_hoje DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN faturamento DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN tempo_atuacao DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN quantos_ml DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN tempo_conhece_pati DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN onde_conheceu DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN melhor_periodo_contato DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN melhor_forma_contato DROP NOT NULL;
ALTER TABLE leads ALTER COLUMN investe_trafego_pago DROP NOT NULL;

ALTER TABLE perdidos ALTER COLUMN score_lead DROP NOT NULL;
ALTER TABLE perdidos ALTER COLUMN funil DROP NOT NULL;
ALTER TABLE perdidos ALTER COLUMN motivo_perda DROP NOT NULL;
ALTER TABLE perdidos ALTER COLUMN estagio DROP NOT NULL;
