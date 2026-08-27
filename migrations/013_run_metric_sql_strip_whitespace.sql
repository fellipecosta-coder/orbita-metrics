-- ============================================================================
-- Fix: run_metric_sql falhava com SQL multi-linha porque trim() default
-- só strip espaços, não newlines/tabs. Substitui por regex pra normalizar.
--
-- Antes:  trim('\n  SELECT ...') → '\n  SELECT ...'  (LIKE 'SELECT%' falha)
-- Depois: regexp_replace(...) elimina whitespace líder/trailing inclui \n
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
  IF query_sql IS NULL OR length(trim(query_sql)) = 0 THEN
    RAISE EXCEPTION 'SQL vazio';
  END IF;

  -- Normaliza: strip whitespace (incl. \n \t) líder/trailing E uppercase
  normalized := upper(regexp_replace(query_sql, '^\s+|\s+$', '', 'g'));

  IF NOT (normalized LIKE 'SELECT%' OR normalized LIKE 'WITH%') THEN
    RAISE EXCEPTION 'Apenas SELECT/WITH são permitidos. Recebido: %', substring(normalized for 50);
  END IF;

  IF normalized ~ '\m(DELETE|UPDATE|INSERT|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|EXECUTE|COPY|LISTEN|NOTIFY)\M' THEN
    RAISE EXCEPTION 'SQL contém comando proibido. Apenas leitura é permitida.';
  END IF;

  PERFORM set_config('statement_timeout', '10000', true);

  EXECUTE 'SELECT COALESCE(jsonb_agg(t), ''[]''::jsonb) FROM (' || query_sql || ') AS t'
    INTO result;

  RETURN result;
END;
$$;
