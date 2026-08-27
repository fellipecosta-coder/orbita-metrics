-- 025_identidade_cs_e_poluicao.sql
-- Auditoria de valores 2026-06-18 (docs/auditoria-valores-prod-2026-06-18.md), P2.1.
-- Autorizado pelo PO: Talita = Talita Marques; Tâmara = Tâmara Salgado;
-- 'Órbita Suporte' e 'Não Registrado' = NÃO-vendedor (→ 'Não atribuído').
--
-- Problema: a VIEW `hub` resolve closer/sdr ao canônico via usuario_aliases→usuarios,
-- mas Talita/Tâmara (CS) NÃO estão no roster `usuarios` (20 linhas, comercial) →
-- caem no texto cru e fragmentam o ranking de CS. E 'Órbita Suporte' (78 vendas reais
-- de baixo ticket) / 'Não Registrado' (99 renov/asc) poluem como se fossem closers.
--
-- Correção: normaliza o TEXTO nas tabelas-fonte (o hub lê esse texto). As VENDAS
-- são preservadas — só muda o RÓTULO de closer. NÃO altera valor/contagem (gate de
-- paridade abaixo aborta a migration se o total do hub mudar).
--
-- Durabilidade: api/shared_constants._VAZIOS (poluição) + CLOSER_ALIASES
-- (Talita/Tâmara) garantem que re-syncs futuros normalizem na escrita.
--
-- Idempotente: rodar 2x é no-op (os nomes já estarão canônicos).

BEGIN;

-- snapshot de paridade (count + soma) ANTES
CREATE TEMP TABLE _parity_before ON COMMIT DROP AS
  SELECT count(*) AS n, COALESCE(sum(valor), 0)::numeric AS v FROM hub;

-- 1) Fragmentação CS (ramo cs_renovacoes_ascensoes.vendedora = closer no hub)
UPDATE cs_renovacoes_ascensoes SET vendedora = 'Talita Marques',   updated_at = now() WHERE vendedora = 'Talita';
UPDATE cs_renovacoes_ascensoes SET vendedora = 'Tâmara Salgado', updated_at = now() WHERE vendedora = 'Tâmara';

-- 2) Fragmentação no ramo Slack (vendas_recentes.closer)
UPDATE vendas_recentes SET closer = 'Talita Marques' WHERE closer = 'Talita';

-- 3) Poluição → 'Não atribuído' (vendas reais preservadas; só o closer é corrigido)
--    vendas.closer é NOT NULL e o sync grava canonical_closer('') = 'Não atribuído';
--    espelhamos isso. cs.vendedora NULL → o COALESCE da VIEW também rende 'Não atribuído'.
UPDATE vendas SET closer = 'Não atribuído' WHERE closer = 'Órbita Suporte';
UPDATE cs_renovacoes_ascensoes SET vendedora = NULL, updated_at = now() WHERE vendedora = 'Não Registrado';

-- 4) Artefatos de parsing que vazaram no SDR (sync Slack capturou separador/label).
--    Durabilidade: _sync_common._is_junk_pessoa já barra isso em re-syncs futuros.
UPDATE vendas_recentes SET sdr = NULL
 WHERE sdr = '-----------------------------' OR sdr ILIKE '%Funil:%' OR sdr !~ '[A-Za-zÀ-ÿ]';

-- gate de paridade: total do hub NÃO pode mudar (só rótulos de closer mudam)
DO $$
DECLARE b record; a record;
BEGIN
  SELECT * INTO b FROM _parity_before;
  SELECT count(*) AS n, COALESCE(sum(valor), 0)::numeric AS v INTO a FROM hub;
  IF a.n <> b.n OR a.v <> b.v THEN
    RAISE EXCEPTION 'PARIDADE QUEBRADA — antes(n=%, v=%) depois(n=%, v=%). Rollback.',
      b.n, b.v, a.n, a.v;
  END IF;
  RAISE NOTICE 'Paridade OK: hub mantém n=% e v=%.', a.n, a.v;
END $$;

COMMIT;
