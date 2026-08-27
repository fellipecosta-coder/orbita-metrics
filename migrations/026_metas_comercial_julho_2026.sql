-- ============================================================================
-- 026 — Metas comerciais Julho 2026
--
-- Inserção das metas mensais do squad comercial para julho/2026.
-- Valores iguais a junho/2026 (confirmado pelo PO em 2026-06-26).
--
-- Para meses futuros: executar script equivalente com os novos valores
-- ou usar o Admin UI em /admin/metas quando disponível.
-- Idempotente: ON CONFLICT atualiza valor e timestamp.
-- ============================================================================

BEGIN;

-- Meta de faturamento do squad comercial (receita_vendas_novas)
-- Lida pelo endpoint _resolveMeta() em app/api/dashboard_data/route.ts
INSERT INTO metas (metric, periodo, ano, mes, valor, observacao)
VALUES ('receita_vendas_novas', 'mensal', 2026, 7, 2400000,
        'Meta squad comercial julho/2026 — igual junho (confirmado PO 2026-06-26)')
ON CONFLICT (metric, periodo, ano, mes, trimestre)
  DO UPDATE SET valor = EXCLUDED.valor,
                observacao = EXCLUDED.observacao,
                atualizado_em = NOW();

-- Metas individuais SDRs (inseridas como referência; o sistema usa lib/config.ts METAS_SDR)
-- Quando o Admin UI de metas individuais estiver pronto, estas linhas alimentarão a UI.
INSERT INTO metas (metric, periodo, ano, mes, valor, observacao)
VALUES
  ('agendamentos_sdr_ana_carolina',   'mensal', 2026, 7,  72, 'SDR Ana Carolina — agend. julho/2026'),
  ('agendamentos_sdr_vitoria_camargo', 'mensal', 2026, 7,  90, 'SDR Vitória Camargo — agend. julho/2026'),
  ('agendamentos_sdr_bianca',    'mensal', 2026, 7,  44, 'SDR Bianca Teixeira — agend. julho/2026'),
  ('agendamentos_sdr_fernanda_teixeira', 'mensal', 2026, 7,  34, 'SDR Fernanda Teixeira — agend. julho/2026')
ON CONFLICT (metric, periodo, ano, mes, trimestre)
  DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = NOW();

-- Metas individuais Closers
INSERT INTO metas (metric, periodo, ano, mes, valor, observacao)
VALUES
  ('faturamento_closer_helena',      'mensal', 2026, 7, 721000, 'Closer Helena Bracco — fat. julho/2026'),
  ('faturamento_closer_marina',     'mensal', 2026, 7, 643000, 'Closer Marina Rocha — fat. julho/2026'),
  ('faturamento_closer_julia',    'mensal', 2026, 7, 578000, 'Closer Júlia Rocha — fat. julho/2026'),
  ('faturamento_closer_joao_pedro_vitor', 'mensal', 2026, 7, 458000, 'Closer João Pedro Nunes — fat. julho/2026')
ON CONFLICT (metric, periodo, ano, mes, trimestre)
  DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = NOW();

COMMIT;
