-- The Supabase RPC runs with the caller's privileges. Migration 0113
-- already seeded the singleton, so the service never inserts or deletes it.
REVOKE ALL ON FUNCTION routing_rules_v1(text,jsonb,text) FROM PUBLIC;
DO $roles$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    GRANT SELECT, UPDATE ON routing_rules TO service_role;
    GRANT EXECUTE ON FUNCTION routing_rules_v1(text,jsonb,text) TO service_role;
  END IF;
END $roles$;
