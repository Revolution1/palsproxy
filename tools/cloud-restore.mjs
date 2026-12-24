import { execFileSync } from "node:child_process";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// Image shared with test-postgres-release.sh. No network, host mounts,
// inherited secrets or user-selectable destination for a restore rehearsal.
export const image =
  "postgres:17.11-alpine@sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73";
const command = `set -eu
cd /tmp
tar xf - schema.dump check.sql
initdb -D /tmp/db --auth-local=trust --encoding=UTF8 --locale=C >/dev/null
pg_ctl -D /tmp/db -o "-k /tmp -c listen_addresses='' -c fsync=off" -l /tmp/server.log -w start >/dev/null
export PGHOST=/tmp PGDATABASE=postgres
psql -Xq -v ON_ERROR_STOP=1 -c 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;'
pg_restore --exit-on-error --single-transaction --no-owner -d postgres schema.dump
psql -XAtq -v ON_ERROR_STOP=1 -f check.sql`;

export function verifyRestore(dir, meta) {
  const { rpc, plan, schema } = meta;
  if (
    schema !== "palsproxy" ||
    rpc.marker !== "palsproxy identity v1 palsproxy" ||
    !rpc.restricted ||
    !rpc.exclusive ||
    rpc.owner !== "postgres" ||
    !plan.ledger?.length
  )
    throw Error("Unverified recovery metadata");
  const signature = "public.palsproxy_identity_v1(text,jsonb,text)";
  const sql =
    rpc.definition +
    `;
REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION ${signature} TO service_role;
COMMENT ON FUNCTION ${signature} IS 'palsproxy identity v1 palsproxy';
SELECT json_agg(json_build_object('version',version,'name',name,'sha256',sha256) ORDER BY version)
  FROM palsproxy.palsproxy_migrations;
SELECT NOT prosecdef AND NOT has_function_privilege('anon',oid,'EXECUTE')
 AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
 AND has_function_privilege('service_role',oid,'EXECUTE')
 FROM pg_proc WHERE oid='${signature}'::regprocedure;
SET ROLE service_role;
SELECT (public.palsproxy_identity_v1('instance_read','{}'::jsonb)->>'site_name') IS NOT NULL AND EXISTS(SELECT 1 FROM palsproxy.members WHERE role='owner' AND status='active');
`;
  const options = { cwd: dir, stdio: "pipe", timeout: 120000 };
  writeFileSync(join(dir, "check.sql"), sql, { mode: 0o600, flag: "wx" });
  execFileSync(
    "tar",
    ["-cf", "rehearse.tar", "schema.dump", "check.sql"],
    options,
  );
  const input = openSync(join(dir, "rehearse.tar"), "r");
  try {
    const output = execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "-i",
        "--log-driver=none",
        "--network=none",
        "--read-only",
        "--user=postgres",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,noexec,size=1g",
        "--tmpfs",
        "/var/lib/postgresql/data:rw,noexec,size=1m",
        "--entrypoint",
        "sh",
        image,
        "-ec",
        command,
      ],
      {
        ...options,
        stdio: [input, "pipe", "pipe"],
        encoding: "utf8",
        timeout: 240000,
      },
    );
    const [rows, acl, owner, ...other] = output.trim().split("\n");
    if (
      !isDeepStrictEqual(JSON.parse(rows), plan.ledger) ||
      acl !== "t" ||
      owner !== "t" ||
      other.length
    )
      throw Error("Isolated recovery failed");
  } finally {
    closeSync(input);
  }
}
