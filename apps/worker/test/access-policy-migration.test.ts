import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { AuthRepository } from "../src/repositories/auth.ts";

test("0090 upgrades populated auth without extending or reviving credentials", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const invite = await (
    await f.request("/invitations", "owner", "POST", {})
  ).json();
  const key = await f.createKey("alice", ["members:read"]);
  await f.db
    .prepare("UPDATE invitations SET revoked_at=1 WHERE id=?")
    .bind(invite.id)
    .run();
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?")
    .bind(key.key.id)
    .run();
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE member_id=?")
    .bind(f.ids.bob)
    .run();
  const snapshot = async () =>
    Promise.all(
      ["sessions", "api_keys", "invitations"].map((table) =>
        f.db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all(),
      ),
    );
  const before = await snapshot();
  const authBefore = await f.db
    .prepare(
      "SELECT revision,password_enabled,github_enabled,password_epoch,github_epoch FROM auth_policy WHERE id=1",
    )
    .first();
  // Recreate the real immediately preceding schema with populated credential tables.
  await f.db.prepare("DROP TABLE access_policy").run();
  await f.db
    .prepare("ALTER TABLE auth_policy DROP COLUMN environment_password")
    .run();
  await f.db
    .prepare("ALTER TABLE auth_policy DROP COLUMN environment_github")
    .run();
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0090_access_policy.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  const after = await snapshot();
  assert.deepEqual(
    after.map((r) => r.results),
    before.map((r) => r.results),
  );
  assert.deepEqual(
    await f.db
      .prepare(
        "SELECT revision,password_enabled,github_enabled,password_epoch,github_epoch FROM auth_policy WHERE id=1",
      )
      .first(),
    authBefore,
  );
  const policy = await new AuthRepository(f.db).policy(f.env);
  assert.equal(policy.session_days, 7);
  assert.equal(policy.environment_password, policy.password_enabled);
  assert.equal(policy.environment_github, policy.github_enabled);
  assert.equal((await f.request("/members", "bob")).status, 401);
  assert.equal((await f.request("/members", key.token)).status, 401);
  assert.equal((await f.request("/members", "alice")).status, 200);
  const access = await f.db
    .prepare(
      "SELECT invitation_days,key_days,member_invitations,member_limit FROM access_policy",
    )
    .first<{
      invitation_days: number;
      key_days: number;
      member_invitations: number;
      member_limit: number;
    }>();
  assert.equal(access!.invitation_days, 3);
  assert.equal(access!.key_days, 90);
  assert.equal(access!.member_invitations, 0);
  assert.ok(access!.member_limit >= Object.keys(f.ids).length);
});

test("operator login recovery respects environment and never revives credentials", async (t) => {
  const f = await circleFixture(t);
  const key = await f.createKey("owner", ["site:manage"]);
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?")
    .bind(key.key.id)
    .run();
  await f.db
    .prepare(
      "UPDATE access_policy SET github_allowed=0,password_allowed=0,invitation_days=9,key_days=12,member_limit=40",
    )
    .run();
  await f.db
    .prepare(
      "UPDATE auth_policy SET password_enabled=0,github_enabled=0,environment_password=0,environment_github=1,password_epoch=password_epoch+1,github_epoch=github_epoch+1",
    )
    .run();
  const before = await f.db
    .prepare("SELECT password_epoch,github_epoch FROM auth_policy")
    .first<{ password_epoch: number; github_epoch: number }>();
  const sql = await readFile(
    new URL("../../../tools/access-login-recovery.sql", import.meta.url),
    "utf8",
  );
  await f.db.batch(migrationStatements(sql).map((s) => f.db.prepare(s)));
  const after = await f.db
    .prepare(
      "SELECT password_epoch,github_epoch,password_enabled,github_enabled FROM auth_policy",
    )
    .first<{
      password_epoch: number;
      github_epoch: number;
      password_enabled: number;
      github_enabled: number;
    }>();
  assert.equal(after!.password_enabled, 0);
  assert.equal(after!.github_enabled, 1);
  assert.equal(after!.password_epoch, before!.password_epoch + 1);
  assert.equal(after!.github_epoch, before!.github_epoch + 1);
  assert.deepEqual(
    await f.db
      .prepare(
        "SELECT invitation_days,key_days,member_limit FROM access_policy",
      )
      .first(),
    { invitation_days: 9, key_days: 12, member_limit: 40 },
  );
  // Match the documented deployment upper bound before authenticating.
  f.env.AUTH_EMAIL_PASSWORD_ENABLED = "false";
  assert.equal((await f.request("/members", "owner")).status, 401);
  assert.equal((await f.request("/members", key.token)).status, 401);
});
