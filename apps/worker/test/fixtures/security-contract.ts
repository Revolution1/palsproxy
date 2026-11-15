import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { identityDatabase } from "./identity-database.ts";
import { initialize } from "../../src/services/setup.ts";
import { digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SessionService } from "../../src/services/sessions.ts";
import { AccessPolicyService } from "../../src/services/access-policy.ts";
import type { Principal } from "../../src/services/principal.ts";
import app from "../../src/index.ts";
export async function securityContract(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
) {
  const f = await identityDatabase(t, provider);
  f.env.POSTGRES_FEATURE_SET = "identity-preview";
  await initialize(
    instanceStore(f.env),
    {
      siteName: "Security parity",
      ownerName: "Owner",
      ownerEmail: "security@example.invalid",
    },
    "security-setup-original",
  );
  const auth = await AuthService.create(f.env),
    password = "security-contract-long-password";
  const token = await auth.bootstrap(
    "security@example.invalid",
    password,
    f.env.SETUP_SECRET!,
  );
  const row = (await auth.session(token))!,
    p: Principal = {
      id: row.id,
      role: row.role,
      kind: "session",
      hash: await digest(token),
      created_at: row.created_at,
    };
  const second = await auth.login("security@example.invalid", password);
  await auth.login("security@example.invalid", password);
  const sessions = new SessionService(f.env, p),
    before = await sessions.list();
  assert.equal(before.total, 3);
  assert.equal(before.other_sessions, 2);
  assert.equal(before.items.filter((s) => s.current).length, 1);
  assert.ok(!JSON.stringify(before).includes(p.hash));
  const revoked = await Promise.all([
    sessions.revokeOthers("security-revoke-original"),
    sessions.revokeOthers("security-revoke-original"),
  ]);
  assert.deepEqual(revoked, [{ revoked_count: 2 }, { revoked_count: 2 }]);
  assert.equal(await auth.session(second), null);
  assert.ok(await auth.session(token));
  const later = await auth.login("security@example.invalid", password);
  assert.deepEqual(await sessions.revokeOthers("security-revoke-original"), {
    revoked_count: 2,
  });
  assert.ok(
    await auth.session(later),
    "Receipt replay must not revoke a newer session",
  );
  const policy = new AccessPolicyService(f.env, p),
    initial = await policy.read();
  const { revision, member_count, environment, ...input } = initial;
  await assert.rejects(
    policy.update(revision, {
      ...input,
      password_allowed: false,
      github_allowed: false,
    }),
    { code: "revision_conflict" },
  );
  assert.equal((await policy.read()).revision, revision);
  assert.deepEqual(
    await policy.update(revision, { ...input, invitation_days: 5 }),
    { ok: true },
  );
  await assert.rejects(policy.update(revision, input), {
    code: "revision_conflict",
  });
  const parallel = await Promise.allSettled([
    policy.update(revision + 1, { ...input, invitation_days: 6 }),
    policy.update(revision + 1, { ...input, invitation_days: 7 }),
  ]);
  assert.equal(parallel.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    (parallel.find((x) => x.status === "rejected") as PromiseRejectedResult)
      .reason.code,
    "revision_conflict",
  );
  await assert.rejects(
    new AccessPolicyService(f.env, { ...p, role: "admin" }).read(),
    { code: "forbidden" },
  );
  const headers = {
    Cookie: "__Host-palsproxy_session=" + token,
    Origin: f.env.APP_ORIGIN!,
  };
  let r = await app.request(
    f.env.APP_ORIGIN + "/api/v1/auth/sessions",
    { headers },
    f.env,
  );
  assert.equal(r.status, 200);
  assert.equal((await r.json()).total, 2);
  r = await app.request(
    f.env.APP_ORIGIN + "/api/v1/admin/access",
    { headers },
    f.env,
  );
  assert.equal(r.status, 200);
  const snapshotTime = Math.floor(Date.now() / 1000);
  if (f.env.PG)
    await f.env.PG.transaction((tx) =>
      tx.query(
        "INSERT INTO sessions(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at) SELECT lpad(to_hex(n),64,'0'),$1,'password',$2,1,$3::bigint,$3::bigint+86400 FROM generate_series(1,52) n",
        [p.id, auth.policy.password_epoch, snapshotTime],
      ),
    );
  else
    await f.env.DB!.batch(
      Array.from({ length: 52 }, (_, i) =>
        f.env
          .DB!.prepare(
            "INSERT INTO sessions(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at) VALUES(?,?,'password',?,1,?,?)",
          )
          .bind(
            (i + 1).toString(16).padStart(64, "0"),
            p.id,
            auth.policy.password_epoch,
            snapshotTime,
            snapshotTime + 86400,
          ),
      ),
    );
  const firstPage = await sessions.list();
  assert.equal(firstPage.total, 54);
  assert.equal(firstPage.items.length, 50);
  assert.ok(firstPage.next_cursor);
  const secondPage = await sessions.list(firstPage.next_cursor!);
  assert.equal(secondPage.items.length, 4);
  assert.equal(secondPage.next_cursor, null);
  assert.equal(
    new Set([...firstPage.items, ...secondPage.items].map((s) => s.id)).size,
    54,
  );
  // Bypass the service's in-memory freshness check to exercise the database's actual session timestamp.
  const now = Math.floor(Date.now() / 1000);
  if (f.env.PG)
    await f.env.PG.transaction((tx) =>
      tx.query("UPDATE sessions SET created_at=$1 WHERE token_hash=$2", [
        now - 601,
        p.hash,
      ]),
    );
  else
    await f.env
      .DB!.prepare("UPDATE sessions SET created_at=? WHERE token_hash=?")
      .bind(now - 601, p.hash)
      .run();
  await assert.rejects(sessions.revokeOthers("security-stale-command"), {
    code: "reauthentication_required",
  });
  await assert.rejects(policy.update(revision + 2, input), {
    code: "reauthentication_required",
  });
  await auth.logout(token);
  await assert.rejects(sessions.list(), { code: "authentication_required" });
  await assert.rejects(policy.read(), { code: "forbidden" });
  t.diagnostic(
    "Own-session listing, replay-safe revoke, policy race/lockout protection, stale and revoked credentials passed.",
  );
}
