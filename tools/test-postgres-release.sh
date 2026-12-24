#!/usr/bin/env bash
# A disposable TLS database. Never inherit a developer's database or proxy.
set -euo pipefail
umask 077
unset PALSPROXY_TEST_PG_PROXY
dir=$(mktemp -d)
cid=
cleanup() {
  if [[ -n "$cid" ]]; then docker stop --time 5 "$cid" >/dev/null; fi
  rm -f "$dir/server.key" "$dir/supabase-ca.crt" "$dir/database.env"
  rmdir "$dir"
}
trap cleanup EXIT
openssl req -new -x509 -nodes -newkey rsa:2048 -days 1 -subj /CN=localhost \
  -keyout "$dir/server.key" -out "$dir/supabase-ca.crt" \
  -config <(printf '[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n')

image=$(cd "$(dirname "$0")" && node --input-type=module -e 'import {image} from "./cloud-restore.mjs"; console.log(image)')
password=$(openssl rand -hex 24)
cid=$(POSTGRES_PASSWORD="$password" docker run --rm -d --log-driver none \
  --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=384m \
  -e POSTGRES_PASSWORD --publish 127.0.0.1::5432 \
  "$image")
port=$(docker port "$cid" 5432/tcp | awk -F: '/^127\.0\.0\.1:/{print $2}')
[[ "$port" =~ ^[0-9]+$ ]]
export PALSPROXY_TEST_POSTGRES_ENV="$dir/database.env"
printf 'DATABASE_URL=postgresql://postgres:%s@127.0.0.1:%s/postgres\n' "$password" "$port" >"$PALSPROXY_TEST_POSTGRES_ENV"

for i in {1..45}; do
  if docker exec "$cid" pg_isready -U postgres -h 127.0.0.1 >/dev/null; then break; fi
  if [[ $i == 45 ]]; then echo "PostgreSQL startup timed out" >&2; exit 1; fi
  sleep 1
done
docker cp "$dir/supabase-ca.crt" "$cid:/tmp/server.crt"
docker cp "$dir/server.key" "$cid:/tmp/server.key"
docker exec "$cid" sh -ec 'chown postgres:postgres /tmp/server.crt /tmp/server.key && chmod 600 /tmp/server.key'
docker exec -i "$cid" psql -Xq -v ON_ERROR_STOP=1 -U postgres <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE authenticator;
CREATE ROLE service_role;
ALTER SYSTEM SET ssl_cert_file='/tmp/server.crt';
ALTER SYSTEM SET ssl_key_file='/tmp/server.key';
ALTER SYSTEM SET ssl=on;
SELECT pg_reload_conf();
SQL
if [[ ${1:-} == --installer ]]; then
  docker exec "$cid" createdb -U postgres cloud_test
  docker exec "$cid" createdb -U postgres restore_test
  node apps/worker/test/integration/site-installer.mjs "$2" "$3"
elif [[ ${1:-} == --package ]]; then
  # Only use the archive produced by this build, never an unverified download.
  for pass in 1 2; do
    node "$2/apps/worker/tools/postgres-migrate.mjs" --env-file "$PALSPROXY_TEST_POSTGRES_ENV" \
      --supabase-identity-function palsproxy_identity_v1 --apply |
      node -e '
        const r = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        if (!r.rpc_installed || !r.version || r.applied !== (process.argv[1] === "1" ? r.version : 0))
          throw Error("Unexpected packaged migration result");
        console.log("Verified packaged database", r.version, "applied", r.applied);
      ' "$pass"
  done
  docker exec -i "$cid" psql -Xq -v ON_ERROR_STOP=1 -U postgres <<'SQL'
SET ROLE service_role;
DO $check$
BEGIN
  IF public.palsproxy_identity_v1('routing_rules_read','{}'::jsonb)->>'revision' IS NULL
     OR has_function_privilege('anon','public.palsproxy_identity_v1(text,jsonb,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.palsproxy_identity_v1(text,jsonb,text)','EXECUTE')
  THEN RAISE EXCEPTION 'Unexpected packaged RPC permissions'; END IF;
END $check$;
SQL
  node apps/worker/test/integration/prebuilt-panel.mjs "$2"
elif [[ ${1:-} == --install ]]; then
  node --test apps/worker/test/integration/browser-sql.mjs
elif [[ ${1:-} == --upgrade ]]; then
  docker exec "$cid" createdb -U postgres restore_test
  node --test apps/worker/test/integration/site-database.mjs
elif [[ ${1:-} == --candidate ]]; then
  node --test apps/worker/test/integration/candidate-rehearsal.ts
else
  node --test apps/worker/test/integration/postgres-release.ts
fi
