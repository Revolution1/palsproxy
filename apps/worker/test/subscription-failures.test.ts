import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SubscriptionService } from "../src/services/subscriptions.ts";
import { AppError } from "../src/services/errors.ts";

test("failed saves reuse safe audit events without creating configuration versions; reads and writes enforce current ownership and key scope", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "private.invalid",
          port: 443,
          password: "secret",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const input = {
    name: "Original",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", input)
  ).json();
  const path = `/subscriptions/${sub.id}`;
  const before = await (await f.request(path, "alice")).json();
  // Reapply the actual additive migration over populated pre-upgrade audit data.
  const auditBefore = await f.db
    .prepare(
      "SELECT id,actor_id,action,resource_id,created_at FROM audit_events ORDER BY id",
    )
    .all();
  await f.db.prepare("DROP INDEX audit_resource_time").run();
  await f.db.prepare("ALTER TABLE audit_events DROP COLUMN error_code").run();
  const { readFile } = await import("node:fs/promises");
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0055_subscription_failure_events.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migration
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (
      await f.db
        .prepare(
          "SELECT id,actor_id,action,resource_id,created_at FROM audit_events ORDER BY id",
        )
        .all()
    ).results,
    auditBefore.results,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT count(*) AS n FROM audit_events WHERE error_code IS NOT NULL",
      )
      .first("n"),
    0,
  );
  const failedInput = {
    ...input,
    name: "do-not-log-submitted-name",
    inputs: [{ ...input.inputs[0], source_id: crypto.randomUUID() }],
  };
  const failedResponse = await f.request(path, "alice", "PUT", failedInput, { "If-Match": '"1"' });
  assert.equal(failedResponse.status, 409);
  const failedAudit = await f.db.prepare("SELECT request_id FROM audit_events WHERE resource_id=? AND action='subscription.update_failed'").bind(sub.id).first();
  assert.equal(failedAudit?.request_id, failedResponse.headers.get("X-Request-Id"));
  let rows = await (await f.request(path + "/failures", "alice")).json();
  assert.equal(rows.items.length, 1);
  assert.equal(rows.items[0].error_code, "subscription_required_source");
  assert.equal(rows.items[0].action, "subscription.update_failed");
  assert(!JSON.stringify(rows).includes("do-not-log"));
  assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  assert.equal(
    (await (await f.request(path + "/history", "alice")).json()).items.length,
    1,
  );
  const activity = await (
    await f.request(
      `/activity?object=subscription&resource_id=${sub.id}`,
      "alice",
    )
  ).json();
  const event = activity.items.find(
    (e: any) => e.action === "subscription.update_failed",
  );
  assert.equal(event.id, rows.items[0].id);
  assert.equal(event.error_code, "subscription_required_source");
  assert.equal(event.result, "failed");
  for (const actor of ["bob", "owner"]) {
    assert.equal((await f.request(path + "/failures", actor)).status, 404);
    assert.equal(
      (await f.request(path, actor, "PUT", failedInput, { "If-Match": '"1"' }))
        .status,
      404,
    );
  }
  const key = await f.createKey("alice", ["subscriptions:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [sub.id], allow_create: false },
  });
  assert.equal((await f.request(path + "/failures", key.token)).status, 200);
  assert.equal(
    (
      await f.request(path, key.token, "PUT", failedInput, {
        "If-Match": '"1"',
      })
    ).status,
    403,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal((await f.request(path + "/failures", key.token)).status, 404);
  assert.equal(
    (await f.request(path + "/failures?cursor=bad", "alice")).status,
    400,
  );
  // Unknown/storage outcomes are never mislabeled as definite failed writes.
  const validate = SubscriptionService.prototype.validate;
  SubscriptionService.prototype.validate = async () => {
    throw new AppError("storage_unavailable", 503, "private-error-canary");
  };
  try {
    assert.equal(
      (await f.request(path, "alice", "PUT", input, { "If-Match": '"1"' }))
        .status,
      503,
    );
  } finally {
    SubscriptionService.prototype.validate = validate;
  }
  rows = await (await f.request(path + "/failures", "alice")).json();
  assert.equal(rows.items.length, 1);
  const history = (await (await f.request(path + "/history", "alice")).json())
    .items[0];
  const preview = await (
    await f.request(
      path + `/history/${history.id}/restore-preview`,
      "alice",
      "POST",
      {},
    )
  ).json();
  assert.equal(
    (
      await f.request(
        path + `/history/${history.id}/restore`,
        "alice",
        "POST",
        { preview_token: preview.preview_token },
        { "If-Match": '"99"' },
      )
    ).status,
    409,
  );
  rows = await (await f.request(path + "/failures", "alice")).json();
  assert.equal(rows.items.length, 2);
  assert(
    rows.items.some((e: any) => e.action === "subscription.restore_failed"),
  );
  assert.equal(
    (await (await f.request(path + "/history", "alice")).json()).items.length,
    1,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert(
    !JSON.stringify(
      await f.db
        .prepare("SELECT * FROM audit_events WHERE resource_id=?")
        .bind(sub.id)
        .all(),
    ).includes("private-error-canary"),
  );
  const actor = rows.items[0].actor_id;
  await f.db.batch(
    Array.from({ length: 51 }, (_, index) =>
      f.db
        .prepare(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code) VALUES(?,?,'subscription.update_failed',?,?,'revision_conflict')",
        )
        .bind(
          crypto.randomUUID(),
          actor,
          sub.id,
          new Date(1000 + index).toISOString(),
        ),
    ),
  );
  const first = await (await f.request(path + "/failures", "alice")).json();
  assert.equal(first.items.length, 50);
  assert(first.next_cursor);
  assert.equal(
    (await f.request(path, "alice", "PUT", failedInput, { "If-Match": '"1"' }))
      .status,
    409,
  );
  const second = await (
    await f.request(path + "/failures?cursor=" + first.next_cursor, "alice")
  ).json();
  assert.equal(second.items.length, 3);
  assert.equal(
    new Set([...first.items, ...second.items].map((e) => e.id)).size,
    53,
  );
  assert.equal(second.next_cursor, null);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const operation = spec.paths["/api/v1/subscriptions/{id}/failures"].get;
  assert(
    operation.parameters.some(
      (p: { name: string; schema: { format?: string } }) =>
        p.name === "cursor" && p.schema.format === "uuid",
    ),
  );
  assert.equal(
    operation.responses["200"].content["application/json"].schema.$ref,
    "#/components/schemas/SubscriptionFailures",
  );
});
