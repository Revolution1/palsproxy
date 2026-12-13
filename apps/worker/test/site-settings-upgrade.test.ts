import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { CircleService } from "../src/services/circle.ts";
import { digest } from "../src/services/setup.ts";
test("site preferences upgrade preserves a populated instance and existing credentials", async (t) => {
  const f = await circleFixture(t);
  await f.db
    .prepare(
      "UPDATE instance_state SET site_name='Existing circle',revision=8 WHERE id=1",
    )
    .run();
  const key = await f.createKey("alice");
  const original = await f.db
    .prepare(
      "SELECT id,site_name,revision,initialized_at,setup_key FROM instance_state",
    )
    .first();
  const sessions = await f.db
    .prepare("SELECT * FROM sessions ORDER BY token_hash")
    .all();
  const keys = await f.db.prepare("SELECT * FROM api_keys ORDER BY id").all();
  for (const column of [
    "description",
    "help_url",
    "default_language",
    "timezone",
  ])
    await f.db
      .prepare("ALTER TABLE instance_state DROP COLUMN " + column)
      .run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0088_site_preferences.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(migration).map((sql) => f.db.prepare(sql)),
  );
  assert.deepEqual(
    await f.db
      .prepare(
        "SELECT id,site_name,revision,initialized_at,setup_key FROM instance_state",
      )
      .first(),
    original,
  );
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM sessions ORDER BY token_hash").all())
      .results,
    sessions.results,
  );
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM api_keys ORDER BY id").all()).results,
    keys.results,
  );
  const site = await (await f.request("/admin/site", "owner")).json();
  assert.equal(site.site_name, "Existing circle");
  assert.equal(site.revision, 8);
  assert.equal(site.description, "");
  assert.equal(site.help_url, "");
  assert.equal(site.default_language, "zh-CN");
  assert.equal(site.timezone, "Asia/Shanghai");
  assert.equal((await f.request("/members", key.token)).status, 200);
  assert.equal(
    (
      await f.request(
        "/admin/site",
        "owner",
        "PATCH",
        { site_name: "Renamed circle" },
        { "If-Match": '"8"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await f.request("/admin/site", "owner")).json()).timezone,
    "Asia/Shanghai",
  );
});
test("site settings reads and writes recheck a Key revoked after authentication", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("owner");
  const p = {
    id: f.ids.owner,
    role: "owner" as const,
    kind: "key" as const,
    key_id: key.key.id,
    hash: await digest(key.token),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new CircleService(f.env, p),
    before = await service.site();
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(() => service.site(), { code: "forbidden" });
  await assert.rejects(
    () => service.updateSite(before.revision, { site_name: "Unauthorized" }),
    { code: "revision_conflict" },
  );
  const after = await (await f.request("/admin/site", "owner")).json();
  assert.equal(after.site_name, before.site_name);
  assert.equal(after.revision, before.revision);
});
