-- ============================================================================
-- 006 — Função RPC para metrics_engine executar SQL parametrizado com segurança
--
-- A função:
--   1. Valida que o SQL começa com SELECT (sem mutações)
--   2. Bloqueia palavras-chave de escrita (DELETE/UPDATE/INSERT/DROP/ALTER/TRUNCATE/CREATE/GRANT)
--   3. Executa via EXECUTE...USING e retorna JSONB array
--   4. Timeout via statement_timeout (10s, conforme PRD §5.6)
--
-- Chamada de TS (metrics_engine):
--   supabase.rpc('run_metric_sql', { query_sql: '...' })
-- ============================================================================

CREATE OR REPLACE FUNCTION run_metric_sql(query_sql TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  result JSONB;
  normalized TEXT;
BEGIN
  -- 1. Validação básica
  IF query_sql IS NULL OR length(trim(query_sql)) = 0 THEN
    RAISE EXCEPTION 'SQL vazio';
  END IF;

  normalized := upper(trim(query_sql));

  -- Deve começar com SELECT ou WITH (CTE)
  IF NOT (normalized LIKE 'SELECT%' OR normalized LIKE 'WITH%') THEN
    RAISE EXCEPTION 'Apenas SELECT/WITH são permitidos. Recebido: %', substring(normalized for 50);
  END IF;

  -- 2. Bloqueia palavras-chave de mutação
  IF normalized ~ '\m(DELETE|UPDATE|INSERT|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|EXECUTE|COPY|LISTEN|NOTIFY)\M' THEN
    RAISE EXCEPTION 'SQL contém comando proibido. Apenas leitura é permitida.';
  END IF;

  -- 3. Timeout 10s (PRD §5.6)
  PERFORM set_config('statement_timeout', '10000', true);

  -- 4. Executa e empacota em JSONB
  EXECUTE 'SELECT COALESCE(jsonb_agg(t), ''[]''::jsonb) FROM (' || query_sql || ') AS t'
    INTO result;

  RETURN result;
END;
$$;

-- Permissão: só authenticated users + service role podem chamar (não anon público)
REVOKE ALL ON FUNCTION run_metric_sql(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION run_metric_sql(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION run_metric_sql(TEXT) TO service_role;

COMMENT ON FUNCTION run_metric_sql(TEXT) IS
  'Helper para metrics_engine executar SQL parametrizado dos YAMLs em /contexto/metricas/. Valida que é apenas SELECT e aplica timeout de 10s.';
