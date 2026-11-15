-- Internal quota admission for fetches, scripts, builds and downloads. The caller
-- authorizes the operation first; no client-provided day, limit or SQL identifier.
CREATE FUNCTION usage_admit_v1(p_input JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE metric_name TEXT:=p_input->>'metric'; daily_limit INTEGER; admitted_count INTEGER;
BEGIN
 IF metric_name IS NULL OR metric_name NOT IN ('builds','fetches','scripts','requests') THEN
  RETURN jsonb_build_object('error','invalid_input');
 END IF;
 SELECT CASE metric_name WHEN 'builds' THEN daily_builds WHEN 'fetches' THEN daily_fetches WHEN 'scripts' THEN daily_scripts WHEN 'requests' THEN daily_requests END
 INTO daily_limit FROM usage_policy WHERE id=1 FOR SHARE;
 IF daily_limit IS NULL THEN RETURN jsonb_build_object('error','usage_budget_exceeded');END IF;
 INSERT INTO usage_daily(day,metric,admitted)
 VALUES(floor(extract(epoch FROM clock_timestamp())/86400)::INTEGER,metric_name,1)
 ON CONFLICT(day,metric) DO UPDATE SET admitted=usage_daily.admitted+1
 WHERE usage_daily.admitted<daily_limit RETURNING admitted INTO admitted_count;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','usage_budget_exceeded');END IF;
 RETURN jsonb_build_object('data',admitted_count);
END $fn$;
REVOKE ALL ON FUNCTION usage_admit_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION usage_admit_v1(JSONB) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION usage_admit_v1(JSONB) TO service_role;END IF;
END $roles$;
