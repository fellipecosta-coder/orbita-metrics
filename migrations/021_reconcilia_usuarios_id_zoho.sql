-- 021_reconcilia_usuarios_id_zoho.sql
-- Padrão de identidade (docs/padrao-identidade-slack-2026-06-10.md): a chave canônica
-- de pessoa é o Zoho user id (== usuarios.id p/ quem é user do Zoho). A `usuarios`
-- tinha ids SINTÉTICOS legados (ex:*, orbita-metrics-*) criados como fallback quando o
-- Owner.id do Zoho não era capturado. Isto unifica os sintéticos com refs ao id Zoho
-- real, repointando todas as FKs (vendas/agendamentos/leads/perdidos/usuario_aliases)
-- e removendo o sintético. Habilita ingestão por Owner.id sem duplicar.
--
-- ESCOPO: só os sintéticos que (a) têm refs e (b) têm id Zoho conhecido (via
-- source_payload dos deals). Pares:
--   ex:beatriz_kohl     → 6001041000115684001 (Beatriz Kohl)
--   ex:denise_fontes    → 6001041000115682001 (Denise Fontes)
--   orbita-metrics-gustavo → 6001041000062206001 (Gustavo Vidigal)
-- FICAM como estão (fora de escopo):
--   - Liderança orbita-metrics-duarte/tome/otavio/bruno (0 refs; não são users Zoho)
--   - none:nao_atribuido (sentinela proposital "sem pessoa")
--   - ex:vitoria_nogueira (380 refs) e ex:camila_serra (3) — id Zoho NÃO recuperável
--     (refs vêm de Sheets, sem source_payload). Pendentes de lookup no Zoho /users
--     (escopo OAuth atual bloqueia o endpoint users).
--
-- Trava contornada: usuarios.nome E usuarios.email são UNIQUE → libera ambos no
-- sintético (rename + email NULL) ANTES de inserir o gêmeo Zoho.
-- Idempotente (re-rodar pula pares já reconciliados). Validado via dry-run (ROLLBACK):
-- 0 refs/sintéticos restantes, total usuarios inalterado (20), hub 1443.

BEGIN;

DO $recon$
DECLARE
  pairs text[][] := ARRAY[
    ['ex:beatriz_kohl',     '6001041000115684001'],
    ['ex:denise_fontes',    '6001041000115682001'],
    ['orbita-metrics-gustavo', '6001041000062206001']
  ];
  p text[];
  v_email text; v_nome text; v_papel text; v_ativo boolean; v_slack text; v_role text;
BEGIN
  FOREACH p SLICE 1 IN ARRAY pairs LOOP
    IF NOT EXISTS (SELECT 1 FROM usuarios WHERE id = p[1]) THEN
      CONTINUE;  -- já reconciliado
    END IF;
    SELECT email, nome, papel, ativo, slack_id, role_acesso
      INTO v_email, v_nome, v_papel, v_ativo, v_slack, v_role
      FROM usuarios WHERE id = p[1];

    -- libera nome+email do sintético (ambos UNIQUE) antes de criar o gêmeo
    UPDATE usuarios SET nome = nome || ' [migrado]', email = NULL WHERE id = p[1];

    -- cria o usuario com o id Zoho real (atributos do sintético)
    INSERT INTO usuarios (id, nome, papel, ativo, email, slack_id, role_acesso,
                          observacao_seed, created_at, updated_at)
      VALUES (p[2], v_nome, v_papel, v_ativo, v_email, v_slack, v_role,
              '[reconciliado de ' || p[1] || ' 2026-06-11]', now(), now())
      ON CONFLICT (id) DO NOTHING;

    -- repointa TODAS as FKs (enumeradas via pg_constraint)
    UPDATE vendas          SET closer_id = p[2] WHERE closer_id = p[1];
    UPDATE vendas          SET sdr_id    = p[2] WHERE sdr_id    = p[1];
    UPDATE agendamentos    SET closer_id = p[2] WHERE closer_id = p[1];
    UPDATE agendamentos    SET sdr_id    = p[2] WHERE sdr_id    = p[1];
    UPDATE leads           SET sdr_id    = p[2] WHERE sdr_id    = p[1];
    UPDATE perdidos        SET sdr_id    = p[2] WHERE sdr_id    = p[1];
    UPDATE usuario_aliases SET usuario_id = p[2] WHERE usuario_id = p[1];

    DELETE FROM usuarios WHERE id = p[1];
  END LOOP;
END
$recon$;

COMMIT;
