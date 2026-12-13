import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { OperationsRepository } from "../src/repositories/operations.ts";
import { OperationsService } from "../src/services/operations.ts";
import { digest } from "../src/services/setup.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { runSyncAfterInterval } from "./fixtures/source-interval.ts";
const remote = {
  kind: "subscription_url",
  name: "Remote",
  url: "https://example.invalid/sub?token=private",
};
test("operation receipts never revive revoked manager Key authorization", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", remote)
  ).json();
  const key = await f.createKey("owner");
  const p = {
    id: f.ids.owner,
    kind: "key" as const,
    role: "owner" as const,
    key_id: key.key.id,
    hash: await digest(key.token),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new OperationsService(f.env, p),
    idempotency = crypto.randomUUID();
  await service.act(
    "sync",
    source.remote.sync.id,
    { action: "cancel" },
    idempotency,
  );
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(() => new OperationsRepository(f.db).list(p), {
    code: "forbidden",
  });
  await assert.rejects(
    () =>
      service.act(
        "sync",
        source.remote.sync.id,
        { action: "cancel" },
        idempotency,
      ),
    { code: "forbidden" },
  );
  const audit = await f.db
    .prepare(
      "SELECT count(*) AS n FROM audit_events WHERE action='operation.cancel'",
    )
    .first();
  assert.equal(audit!.n, 1);
});
test("admin cancellation fences an already running fetch before snapshot publication", async (t) => {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", remote)
  ).json();
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>((r) => (started = r)),
    gate = new Promise<void>((r) => (release = r));
  const adapter = new SourceFetcher(f.env);
  adapter.fetch = async () => {
    started();
    await gate;
    return "ss://" + btoa("aes-128-gcm:private") + "@example.invalid:443#Late";
  };
  const job = source.remote.sync.id;
  const running = runSyncAfterInterval(f.env, job, adapter).then(
    (value) => ({ value, error: null }),
    (error) => ({ value: false, error }),
  );
  await ready;
  const cancelled = await f.request(
    "/admin/operations/sync/" + job,
    "owner",
    "POST",
    { action: "cancel" },
  );
  assert.equal(cancelled.status, 200);
  const audit = await f.db
    .prepare(
      "SELECT request_id FROM audit_events WHERE action='operation.cancel' AND resource_id=?",
    )
    .bind(job)
    .first();
  assert.equal(audit!.request_id, cancelled.headers.get("x-request-id"));
  release();
  const result = await running;
  assert.equal(result.error?.code, "revision_conflict");
  const current = await (
    await f.request("/sources/" + source.id, "alice")
  ).json();
  assert.equal(current.revision, source.revision);
  assert.deepEqual(current.nodes, []);
  const stored = await f.db
    .prepare("SELECT state,lease_token FROM source_sync_jobs WHERE id=?")
    .bind(job)
    .first();
  assert.equal(stored!.state, "cancelled");
  assert.equal(stored!.lease_token, null);
});
test("operation metadata pagination and script observation windows use real records", async (t) => {
  const f = await circleFixture(t),
    now = Math.floor(Date.now() / 1000);
  const ids = Array.from({ length: 53 }, () => crypto.randomUUID());
  await f.db.batch(
    ids.map((id) =>
      f.db
        .prepare(
          "INSERT INTO script_execution_runs(id,started_at,state) VALUES(?,?,'running')",
        )
        .bind(id, now - 301),
    ),
  );
  const old = crypto.randomUUID();
  await f.db
    .prepare(
      "INSERT INTO script_execution_runs(id,started_at,state) VALUES(?,?,'running')",
    )
    .bind(old, now - 604801)
    .run();
  const first = await (
    await f.request("/admin/operations?kind=script", "owner")
  ).json();
  assert.equal(first.items.length, 50);
  assert.ok(
    first.items.every(
      (r: any) => r.state === "unknown" && !r.can_retry && !r.can_cancel,
    ),
  );
  const second = await (
    await f.request(
      "/admin/operations?kind=script&cursor=" +
        encodeURIComponent(first.next_cursor),
      "owner",
    )
  ).json();
  assert.equal(second.items.length, 3);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((r) => r.id)).size,
    53,
  );
  assert.equal(
    (await f.request("/admin/operations?kind=certificate", "owner")).status,
    400,
  );
});
