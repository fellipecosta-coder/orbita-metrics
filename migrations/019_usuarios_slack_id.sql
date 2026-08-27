-- 019_usuarios_slack_id.sql
-- Padrão de identidade (docs/padrao-identidade-slack-2026-06-10.md): o Slack UID é a
-- CHAVE ESTÁVEL de cada pessoa. Os bots (#novas-vendas "VENDAS Órbita", #renovações/
-- #novas-vendas-atm "BOT CS") emitem `<@UID|Nome>` em todo registro → keyando por UID
-- elimina duplicatas (Helena/Helena Bracco, Ana Carolina/Carol, mention crua etc.).
--
-- Esta migration: (1) popula usuarios.slack_id com o mapa coletado ao vivo dos canais
-- em 2026-06-10; (2) impõe UNIQUE (um UID = uma pessoa). UIDs/emails confirmados via
-- slack_search_users (role|time no perfil = fonte do roster).
--
-- Idempotente.

BEGIN;

-- 1) Backfill slack_id (só usuarios que já existem no banco)
-- Comercial · Closers de Aquisição
UPDATE usuarios SET slack_id = 'U0FE2DD58B0' WHERE id = '6001041000010905005' AND COALESCE(slack_id,'') = '';  -- Helena Bracco · helenabracco@
UPDATE usuarios SET slack_id = 'U012F7CB0FD' WHERE id = '6001041000071977104' AND COALESCE(slack_id,'') = '';  -- Marina Rocha
UPDATE usuarios SET slack_id = 'U057E824837' WHERE id = '6001041000116233001' AND COALESCE(slack_id,'') = '';  -- João Pedro Nunes
UPDATE usuarios SET slack_id = 'U04579D818F' WHERE id = '6001041000063124001' AND COALESCE(slack_id,'') = '';  -- Júlia Rocha · julia_rocha@

-- Comercial · SDRs / Social Seller
UPDATE usuarios SET slack_id = 'U0A48163C97' WHERE id = '6001041000076436003' AND COALESCE(slack_id,'') = '';  -- Carol Prado (= "Ana Carolina") · carolprado@
UPDATE usuarios SET slack_id = 'U0E88F11604' WHERE id = '6001041000138136001' AND COALESCE(slack_id,'') = '';  -- Bianca Teixeira · bianca.teixeira@
UPDATE usuarios SET slack_id = 'U0F8DEC00DF' WHERE id = '6001041000138155001' AND COALESCE(slack_id,'') = '';  -- Fernanda Teixeira · fernanda.teixeira@

-- 2) Unicidade — um UID só pode pertencer a uma pessoa (trava anti-duplicata)
CREATE UNIQUE INDEX IF NOT EXISTS uidx_usuarios_slack_id
  ON usuarios (slack_id) WHERE slack_id IS NOT NULL AND btrim(slack_id) <> '';

COMMIT;

-- ───────────────────────────────────────────────────────────────────────────
-- PENDENTE (precisa cadastrar a pessoa em `usuarios` antes de gravar o slack_id):
--   Luana Freitas        U03D30F4B8C  luana.santos@   (Social Seller · Comercial)
--   Vitória de Aguiar Camargo  (UID não resolvido na busca; coletar no #novas-vendas)
--   CS / Guardiãs (produto) — não estão em `usuarios`:
--     Talita Marques   U05C884B2DD | Águeda Dorneles  U0899ACC230
--     Tâmara Salgado U0EFB1290D4 | Meena E. Segundo U06224845F5
--     Isabelle Mendes    U0B6AF68D49 | Tainara Custódio U0AE2EE9379
--     Ane Carolina Souza U0F29D88501 (ane.souza@ — homônima da SDR "Ana Carolina"=Carol)
--     Renata A. Vidigal U087FBCAD72
-- ───────────────────────────────────────────────────────────────────────────
