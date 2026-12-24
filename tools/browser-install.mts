import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { identityStatements } from "../apps/worker/src/database/supabase-identity-install.ts";
import { migrationLedger } from "../apps/worker/src/database/postgres-migrations.ts";

export const installerPath = "install/palsproxy.sql";
export function browserSQL() {
  const dir = fileURLToPath(
    new URL("../packages/database/postgres/migrations/", import.meta.url),
  );
  const migrations = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  if (!migrations.length) throw Error("No migrations");
  const parts = migrations.map((name, i) => {
    if (
      !/^\d{4}_[a-z0-9_]+\.sql$/.test(name) ||
      Number(name.slice(0, 4)) !== i + 1
    )
      throw Error("Unexpected migration");
    const sql = readFileSync(join(dir, name), "utf8");
    const sha = createHash("sha256").update(sql).digest("hex");
    return (
      "-- " +
      name +
      "\n" +
      sql +
      "\n;\nINSERT INTO palsproxy_migrations(version,name,sha256) VALUES (" +
      (i + 1) +
      ",'" +
      name +
      "','" +
      sha +
      "');"
    );
  });
  const rpc = identityStatements("palsproxy", "palsproxy_identity_v1").map(
    (sql) =>
      sql.replace(/^CREATE OR REPLACE FUNCTION/, "CREATE FUNCTION") + ";",
  );
  return [
    "-- PalsProxy • empty Supabase project only. Run the complete file once.",
    "BEGIN ISOLATION LEVEL SERIALIZABLE;",
    "SELECT pg_advisory_xact_lock(hashtextextended('palsproxy:migrations:palsproxy',0));",
    `DO $install$
 BEGIN
 IF to_regnamespace('palsproxy') IS NOT NULL OR EXISTS(
 SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='palsproxy_identity_v1'
 ) THEN RAISE EXCEPTION 'Existing installation or RPC. Stop and check ownership.'; END IF;
 END $install$;`,
    "CREATE SCHEMA palsproxy;",
    "SET LOCAL search_path TO palsproxy, pg_catalog;",
    "SET LOCAL default_table_access_method='heap';",
    "REVOKE ALL ON SCHEMA palsproxy FROM PUBLIC;",
    migrationLedger + ";",
    ...parts,
    "REVOKE ALL ON ALL TABLES IN SCHEMA palsproxy FROM PUBLIC;",
    ...rpc,
    `DO $check$
 DECLARE fn regprocedure := 'public.palsproxy_identity_v1(text,jsonb,text)'::regprocedure;
 BEGIN
 IF obj_description(fn,'pg_proc') IS DISTINCT FROM 'palsproxy identity v1 palsproxy'
 OR has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('authenticated',fn,'EXECUTE')
 OR NOT has_function_privilege('service_role',fn,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected RPC privileges'; END IF;
 END $check$;`,
    "SET LOCAL ROLE service_role;",
    "SELECT public.palsproxy_identity_v1('instance_read','{}'::jsonb);",
    "SELECT public.palsproxy_identity_v1('routing_rules_read','{}'::jsonb);",
    "RESET ROLE;",
    "COMMIT;",
    "SELECT 'PalsProxy ready' AS result;\n",
  ].join("\n");
}
