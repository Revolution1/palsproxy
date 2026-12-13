import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { UsagePolicyRepository } from "../src/repositories/usage-policy.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("usage management reads actual counts, enforces versions and retains a recovery path at zero request capacity", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  assert.equal((await f.request("/admin/limits", "alice")).status, 403);
  const initial = await f.request("/admin/limits", "owner");
  assert.equal(initial.status, 200);
  assert.equal(initial.headers.get("cache-control"), "no-store");
  const data = await initial.json();
  assert.equal(data.usage.content_bytes, 0);
  assert.equal(data.policy.sources_per_member, 20);
  assert.equal(data.usage.builds, 0);
  const { revision, ...values } = data.policy;
  const policy = { ...values, daily_requests: 1, daily_scripts: 2 };
  const saved = await f.request("/admin/limits", "admin", "PATCH", policy, {
    "If-Match": '"' + revision + '"',
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal(
    (
      await f.request("/admin/limits", "owner", "PATCH", values, {
        "If-Match": '"' + revision + '"',
      })
    ).status,
    409,
  );
  assert.equal((await f.request("/members", "alice")).status, 200);
  assert.equal((await f.request("/members", "alice")).status, 429);
  const current = await (await f.request("/admin/limits", "owner")).json();
  assert.equal(current.usage.requests, 1);
  assert.equal(current.policy.revision, revision + 1);
  assert.equal(
    (
      await f.request(
        "/admin/limits",
        "owner",
        "PATCH",
        { ...values, daily_requests: 100 },
        { "If-Match": '"' + current.policy.revision + '"' },
      )
    ).status,
    200,
  );
  assert.equal((await f.request("/members", "alice")).status, 200);
  const audit = await f.db
    .prepare(
      "SELECT request_id FROM audit_events WHERE action='site.usage_updated' ORDER BY created_at,id",
    )
    .all();
  assert.equal(audit.results.length, 2);
  assert.ok(
    audit.results.some(
      (r) => r.request_id === saved.headers.get("x-request-id"),
    ),
  );
  const openapi = await (await f.request("/openapi.json")).json();
  const path = openapi.paths["/api/v1/admin/limits"];
  assert.equal("x-required-scope" in path.patch, false);
  assert.ok(path.patch.parameters.some((p: any) => p.name === "If-Match"));
});

test("usage management rechecks Key revocation at final reads and writes", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("owner");
  const p = {
    kind: "key",
    id: f.ids.owner,
    role: "owner",
    key_id: key.key.id,
    hash: await digest(key.token),
  } as Principal;
  const repo = new UsagePolicyRepository(f.db);
  const data = await repo.read(p);
  const { revision, ...input } = data.policy;
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(repo.read(p), { code: "forbidden" });
  await assert.rejects(repo.update(p, revision, input), {
    code: "revision_conflict",
  });
  assert.equal(
    (await f.db.prepare("SELECT revision FROM usage_policy").first())!.revision,
    revision,
  );
});

test("budget migrations preserve existing content and seed refresh history without erasing over-budget data", async (t) => {
  const { readFile } = await import("node:fs/promises");
  const { migrationStatements } =
    await import("./fixtures/migration-statements.ts");
  const f = await circleFixture(t);
  const response = await f.request("/sources", "alice", "POST", {
    name: "Upgrade input",
    kind: "subscription_url",
    url: "https://upstream.example.invalid/sub",
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  await f.db
    .prepare("UPDATE source_sync_jobs SET started_at=1234 WHERE source_id=?")
    .bind(source.id)
    .run();
  await f.db.prepare("DROP TABLE source_fetch_attempts").run();
  const interval = await readFile(
    new URL(
      "../../../packages/database/migrations/0095_source_fetch_intervals.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(interval))
    await f.db.prepare(sql).run();
  assert.equal(
    (await f.db
      .prepare(
        "SELECT attempted_at FROM source_fetch_attempts WHERE source_id=?",
      )
      .bind(source.id)
      .first())!.attempted_at,
    1234,
  );
  const triggers = await f.db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'usage_content_%'",
    )
    .all();
  for (const row of triggers.results)
    await f.db.prepare("DROP TRIGGER " + row.name).run();
  await f.db.prepare("DROP VIEW usage_content_totals").run();
  await f.db
    .prepare("UPDATE source_snapshots SET sealed_nodes=? WHERE source_id=?")
    .bind("x".repeat(1100000), source.id)
    .run();
  await f.db.prepare("UPDATE usage_policy SET content_bytes=1048576").run();
  const content = await readFile(
    new URL(
      "../../../packages/database/migrations/0096_content_budget.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(content)) await f.db.prepare(sql).run();
  assert.equal(
    (await f.db.prepare("SELECT bytes FROM usage_content_totals").first())!
      .bytes,
    1100000,
  );
  await assert.rejects(
    f.db
      .prepare(
        "UPDATE source_snapshots SET sealed_nodes=sealed_nodes||'x' WHERE source_id=?",
      )
      .bind(source.id)
      .run(),
    /usage_content_limit/,
  );
  await f.db
    .prepare(
      "UPDATE source_snapshots SET sealed_nodes='reduced' WHERE source_id=?",
    )
    .bind(source.id)
    .run();
  assert.equal(
    (await f.db.prepare("SELECT bytes FROM usage_content_totals").first())!
      .bytes,
    7,
  );
});
