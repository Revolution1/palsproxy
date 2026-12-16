import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { AuthService } from "../src/services/auth.ts";
import { digest } from "../src/services/setup.ts";
import { sessionListSchema } from "@palsproxy/contracts";

test("own sessions paginate without credentials and exclude revoked, expired and disabled-method sessions", async (t) => {
  const f = await circleFixture(t);
  const auth = await AuthService.create(f.env);
  const tokens: string[] = [];
  for (let i = 0; i < 51; i++)
    tokens.push(await auth.issue(f.ids.alice, "github", 0));
  const response = await f.request("/auth/sessions", "alice");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const first = sessionListSchema.parse(await response.json());
  assert.equal(first.items.length, 50);
  assert.equal(first.total, 52);
  assert.equal(first.other_sessions, 51);
  const second = sessionListSchema.parse(
    await (
      await f.request("/auth/sessions?cursor=" + first.next_cursor, "alice")
    ).json(),
  );
  assert.equal(second.items.length, 2);
  const items = [...first.items, ...second.items];
  assert.equal(new Set(items.map((s) => s.id)).size, 52);
  assert.equal(items.filter((s) => s.current).length, 1);
  const text = JSON.stringify(items);
  for (const token of tokens) {
    assert.equal(text.includes(token), false);
    assert.equal(text.includes(await digest(token)), false);
  }
  assert.deepEqual(Object.keys(items[0]).sort(), [
    "created_at",
    "current",
    "device",
    "expires_at",
    "id",
    "last_active_at",
    "method",
  ]);
  assert.equal((await f.request("/auth/sessions", "none")).status, 401);
  const key = await f.createKey("alice");
  assert.equal((await f.request("/auth/sessions", key.token)).status, 403);
  assert.equal(
    (await f.request("/auth/sessions?member_id=" + f.ids.bob, "alice")).status,
    400,
  );
  assert.equal(
    (await f.request("/auth/sessions?cursor=bad", "alice")).status,
    400,
  );
  await auth.logout(tokens[0]);
  await f.db
    .prepare("UPDATE sessions SET expires_at=1 WHERE token_hash=?")
    .bind(await digest(tokens[1]))
    .run();
  await f.db
    .prepare("UPDATE sessions SET policy_epoch=0 WHERE token_hash=?")
    .bind(await digest(tokens[2]))
    .run();
  const current = sessionListSchema.parse(
    await (await f.request("/auth/sessions", "alice")).json(),
  );
  assert.equal(current.total, 49);
  await f.db
    .prepare(
      "INSERT INTO password_credentials(member_id,password_hash,version,changed_at) VALUES(?,'unused-test-hash',1,1)",
    )
    .bind(f.ids.alice)
    .run();
  await auth.issue(f.ids.alice, "password", 1);
  assert.equal(
    (await (await f.request("/auth/sessions", "alice")).json()).total,
    50,
  );
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "false";
  f.env.AUTH_CONFIG_REVISION = "2";
  assert.equal(
    (await (await f.request("/auth/sessions", "alice")).json()).total,
    49,
  );
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "true";
  f.env.AUTH_CONFIG_REVISION = "3";
  assert.equal(
    (await (await f.request("/auth/sessions", "alice")).json()).total,
    49,
  );
  assert.equal(
    (await (await f.request("/auth/sessions", "bob")).json()).total,
    1,
  );
  const spec = await (await f.request("/openapi.json")).json();
  assert.equal(
    spec.paths["/api/v1/auth/sessions"].get.operationId,
    "listMySessions",
  );
});

test("session ID migration preserves old credentials and assigns independent IDs to legacy inserts", async (t) => {
  const f = await circleFixture(t);
  await f.db.prepare("DROP INDEX sessions_public_id").run();
  await f.db.prepare("DROP INDEX sessions_member_order").run();
  // Restore the schema immediately before 0048, then apply both session migrations in order.
  for (const field of ["last_active_at", "device", "public_id"])
    await f.db.prepare(`ALTER TABLE sessions DROP COLUMN ${field}`).run();
  const before = (
    await f.db.prepare("SELECT * FROM sessions ORDER BY token_hash").all()
  ).results;
  const { readFile } = await import("node:fs/promises");
  const { migrationStatements } =
    await import("./fixtures/migration-statements.ts");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0048_session_public_ids.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  const after = (
    await f.db.prepare("SELECT * FROM sessions ORDER BY token_hash").all()
  ).results;
  assert.deepEqual(
    after.map(({ public_id, ...row }) => row),
    before,
  );
  assert.equal(new Set(after.map((row) => row.public_id)).size, 4);
  const activity = await readFile(new URL(
    "../../../packages/database/migrations/0145_account_sessions.sql", import.meta.url,
  ), "utf8");
  for (const statement of migrationStatements(activity))
    await f.db.prepare(statement).run();
  const legacy = sessionListSchema.parse(await (await f.request("/auth/sessions","alice")).json()).items[0];
  assert.equal(legacy.device,null);
  assert.equal(legacy.last_active_at,null);
  await f.db.prepare("UPDATE sessions SET created_at=created_at-901 WHERE member_id=?").bind(f.ids.alice).run();
  const active = sessionListSchema.parse(await (await f.request("/auth/sessions","alice")).json()).items[0];
  assert.equal(active.id, legacy.id);
  assert.equal(active.created_at, legacy.created_at-901);
  assert.ok(active.last_active_at && active.last_active_at >= legacy.created_at);
  assert.equal((await f.request("/auth/sessions", "alice")).status, 200);
  const auth = await AuthService.create(f.env);
  const token = await auth.issue(f.ids.alice, "github", 0);
  const row = await f.db
    .prepare("SELECT public_id FROM sessions WHERE token_hash=?")
    .bind(await digest(token))
    .first<{ public_id: string }>();
  assert.match(row!.public_id, /^[a-f0-9]{32}$/);
});

test("session listing rejects a revoked principal at the final database read", async (t) => {
  const f = await circleFixture(t);
  const { SessionRepository } = await import("../src/repositories/sessions.ts");
  const raw = f.cookies.alice.split("=")[1];
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(raw),
    created_at: Math.floor(Date.now() / 1000),
  };
  await (await AuthService.create(f.env)).logout(raw);
  await assert.rejects(
    () => new SessionRepository(f.db).list(p),
    (error: any) => error.status === 401,
  );
});

test("revoke others is atomic, session-only and replay-safe after a new sign-in", async (t) => {
  const f = await circleFixture(t);
  const auth = await AuthService.create(f.env);
  const other = await auth.issue(f.ids.alice, "github", 0);
  await f.db
    .prepare(
      "INSERT INTO password_credentials(member_id,password_hash,version,changed_at) VALUES(?,'test-only',1,1)",
    )
    .bind(f.ids.alice)
    .run();
  const password = await auth.issue(f.ids.alice, "password", 1);
  const key = await f.createKey("alice");
  const path = "/auth/sessions/revoke-others";
  assert.equal((await f.request(path, key.token, "POST", {})).status, 403);
  assert.equal((await f.request(path, "none", "POST", {})).status, 401);
  assert.equal(
    (await f.request(path, "alice", "POST", { member_id: f.ids.bob })).status,
    400,
  );
  assert.equal(
    (await f.request(path, "alice", "POST", {}, { "Idempotency-Key": "bad" }))
      .status,
    400,
  );
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  const first = await f.request(path, "alice", "POST", {}, headers);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { revoked_count: 2 });
  assert.equal(await auth.session(other), null);
  assert.equal(await auth.session(password), null);
  assert.equal((await f.request("/auth/sessions", "alice")).status, 200);
  assert.equal((await f.request("/auth/sessions", "bob")).status, 200);
  assert.equal((await f.request("/members", key.token)).status, 200);
  const newer = await auth.issue(f.ids.alice, "github", 0);
  for (const response of await Promise.all([
    f.request(path, "alice", "POST", {}, headers),
    f.request(path, "alice", "POST", {}, headers),
  ])) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { revoked_count: 2 });
  }
  assert.ok(await auth.session(newer));
  assert.equal(
    (await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE action='sessions.revoke_others'",
      )
      .first<{ n: number }>())!.n,
    1,
  );
  assert.deepEqual(await (await f.request(path, "alice", "POST", {})).json(), {
    revoked_count: 1,
  });
  assert.equal(await auth.session(newer), null);
  const spec = await (await f.request("/openapi.json")).json();
  assert.equal(
    spec.paths["/api/v1" + path].post.operationId,
    "revokeOtherSessions",
  );
});

test("revoke others rechecks recent authentication and live credentials in the write transaction", async (t) => {
  const f = await circleFixture(t);
  const auth = await AuthService.create(f.env);
  const raw = f.cookies.alice.split("=")[1];
  const hash = await digest(raw);
  const other = await auth.issue(f.ids.alice, "github", 0);
  const now = Math.floor(Date.now() / 1000);
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash,
    created_at: now,
  };
  const { SessionService } = await import("../src/services/sessions.ts");
  await f.db
    .prepare("UPDATE sessions SET created_at=? WHERE token_hash=?")
    .bind(now - 601, hash)
    .run();
  const response = await f.request(
    "/auth/sessions/revoke-others",
    "alice",
    "POST",
    {},
  );
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "reauthentication_required");
  await assert.rejects(
    () => new SessionService(f.env, p).revokeOthers(crypto.randomUUID()),
    (error: any) => error.status === 401,
  );
  assert.ok(await auth.session(other));
  await auth.logout(raw);
  await assert.rejects(
    () => new SessionService(f.env, p).revokeOthers(crypto.randomUUID()),
    (error: any) => error.status === 401,
  );
  assert.ok(await auth.session(other));
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM session_revocations")
      .first<{ n: number }>())!.n,
    0,
  );
});
