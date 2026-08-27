-- ============================================================================
-- 008 — Adiciona RBAC à tabela usuarios existente
--
-- A tabela `usuarios` já existe com 15 linhas (sync do Zoho). Schema atual:
--   id text PK, nome text, papel text, ativo boolean, slack_id text, ...
--
-- Estendemos com colunas para autenticação e personalização:
--   - email          → identificador principal pro Supabase Auth (UNIQUE)
--   - apelido        → greeting curto ("Olá, Gustavo")
--   - role_acesso    → permissão no Órbita Metrics (separado do `papel` do CRM)
--   - ultimo_login_em
--   - observacao_seed
--
-- Tiers (ask diretoria):
--   admin             → Gustavo, Bruno, Otávio (acesso total)
--   comercial_chat    → Tomé, Duarte (Comercial + Chat apenas)
-- ============================================================================

-- 1. Colunas extras (idempotente)
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS apelido TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS role_acesso TEXT
  CHECK (role_acesso IS NULL OR role_acesso IN (
    'admin', 'director', 'revops', 'comercial_chat', 'closer', 'sdr'
  ));
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS ultimo_login_em TIMESTAMPTZ;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS observacao_seed TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_usuarios_email
  ON usuarios (email) WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_usuarios_role_acesso
  ON usuarios (role_acesso) WHERE ativo = TRUE AND role_acesso IS NOT NULL;

-- ============================================================================
-- Função user_has_access(email, area) — usada pelo middleware Next.js
-- ============================================================================

CREATE OR REPLACE FUNCTION user_has_access(p_email TEXT, p_area TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  v_role TEXT;
BEGIN
  SELECT role_acesso INTO v_role
  FROM usuarios
  WHERE email = p_email AND ativo = TRUE
  LIMIT 1;

  IF v_role IS NULL THEN RETURN FALSE; END IF;
  IF v_role IN ('admin', 'director', 'revops') THEN RETURN TRUE; END IF;
  IF v_role = 'comercial_chat' THEN
    RETURN p_area IN ('chat', 'comercial', 'hub');
  END IF;
  IF v_role IN ('closer', 'sdr') THEN
    RETURN p_area = 'chat';
  END IF;
  RETURN FALSE;
END;
$$;

GRANT EXECUTE ON FUNCTION user_has_access(TEXT, TEXT) TO authenticated;

-- ============================================================================
-- Seed — 5 usuários conforme ask da diretoria
-- ============================================================================

DO $seed$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT * FROM (VALUES
      ('orbita-metrics-gustavo',   'Gustavo Vidigal',  'Gustavo',  'admin',          'gustavo@orbitaedu.com.br'),
      ('orbita-metrics-bruno',    'Bruno',           'Bruno',   'admin',          'bruno@orbitaedu.com.br'),
      ('orbita-metrics-otavio',  'Otávio Reis',    'Otávio', 'admin',          'otavio@orbitaedu.com.br'),
      ('orbita-metrics-tome',    'Rafael Tomé',    'Rafael',  'comercial_chat', 'rafael.tome@orbitaedu.com.br'),
      ('orbita-metrics-duarte',    'Rafael Duarte',    'Duarte',   'comercial_chat', 'rafael.duarte@orbitaedu.com.br')
    ) AS t(id, nome, apelido, role_acesso, email)
  LOOP
    -- Tenta atualizar por nome existente OU por email
    UPDATE usuarios SET
      email = rec.email,
      apelido = rec.apelido,
      role_acesso = rec.role_acesso,
      ativo = TRUE,
      updated_at = NOW()
    WHERE LOWER(nome) = LOWER(rec.nome) OR email = rec.email;

    -- Se não atualizou, cria
    IF NOT FOUND THEN
      INSERT INTO usuarios (id, nome, apelido, papel, role_acesso, ativo, email, observacao_seed, created_at, updated_at)
      VALUES (rec.id, rec.nome, rec.apelido, 'outro', rec.role_acesso, TRUE, rec.email,
              '(seed migrations/008)', NOW(), NOW())
      ON CONFLICT (id) DO NOTHING;
    END IF;
  END LOOP;
END
$seed$;
