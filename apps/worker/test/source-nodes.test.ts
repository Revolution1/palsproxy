import { AppError } from "../src/services/errors.ts";
import {refreshAfterInterval} from "./fixtures/source-interval.ts";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  sourceSchema,
  activitySchema,
  sourceNodeResponseSchema,
  sourceNodeImpactSchema,
  sourceNodeChangedSchema,
  sourceHistoryResponseSchema,
  type ManualNode,
} from "@palsproxy/contracts";
import { SourceNodeService } from "../src/services/source-nodes.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { digest } from "../src/services/setup.ts";
import { unseal } from "../src/crypto/secrets.ts";
import type { Principal } from "../src/services/principal.ts";
type Fixture = Awaited<ReturnType<typeof circleFixture>>;
test("history reports safe terminal sync outcomes without exposing upstream credentials", async (t) => {
  t.mock.method(SourceFetcher.prototype, "fetch", async () => { throw new AppError("source_http_error", 503, "Upstream unavailable", true); });
  const f = await circleFixture(t),
    url =
      "https://upstream.example.invalid/sub?token=synthetic-hidden-upstream";
  const saved = await f.request("/sources", "alice", "POST", {
    name: "Failed upstream",
    kind: "subscription_url",
    url,
  });
  assert.equal(saved.status, 201);
  const source = await saved.json();
  await SourceNodeService.runPendingSyncs(f.env);
  const history = sourceHistoryResponseSchema.parse(
    await (
      await f.request("/sources/" + source.id + "/history", "alice")
    ).json(),
  );
  assert.ok(
    history.items.some(
      (item) =>
        item.kind === "sync" &&
        item.state === "failed" &&
        item.error_code === "source_http_error",
    ),
  );
  assert.equal(
    history.items.filter((item) => item.action === "source.sync_failed").length,
    1,
  );
  await f.db
    .prepare("DELETE FROM audit_events WHERE id=?")
    .bind(source.remote.sync.id)
    .run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0050_source_sync_activity.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (let attempt = 0; attempt < 2; attempt++)
    await f.db.batch(
      migrationStatements(migration).map((sql) => f.db.prepare(sql)),
    );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS count FROM audit_events WHERE id=?")
        .bind(source.remote.sync.id)
        .first()
    )?.count,
    1,
  );
  const activity = activitySchema.parse(
    await (await f.request("/activity", "alice")).json(),
  );
  const task = activity.items.find((item) => item.id === source.remote.sync.id);
  assert.equal(task?.result, "failed");
  assert.equal(task?.error_code, "source_http_error");
  const activityKey = await f.createKey("alice", ["activity:read"]);
  const restricted = activitySchema.parse(await (await f.request("/activity", activityKey.token)).json());
  assert.equal(restricted.items.find((item) => item.id === source.remote.sync.id)?.error_code, null);
  assert.equal(task?.resource_id, source.id);
  assert.equal(task?.target?.name, "Failed upstream");
  const other = activitySchema.parse(
    await (await f.request("/activity", "bob")).json(),
  );
  assert.equal(
    other.items.some((item) => item.id === source.remote.sync.id),
    false,
  );
  assert.ok(!JSON.stringify(activity).includes("synthetic-hidden-upstream"));
  assert.ok(!JSON.stringify(history).includes(url));
  assert.ok(!JSON.stringify(history).includes("synthetic-hidden-upstream"));
  const fetcher = new SourceFetcher(f.env);
  fetcher.fetch = async () =>
    "ss://" +
    btoa("aes-128-gcm:synthetic-sync-secret") +
    "@edge.example.invalid:443#Node";
  await refreshAfterInterval(new SourceService(f.env, await actor(f), fetcher),source.id, 1);
  const success = sourceHistoryResponseSchema.parse(
    await (
      await f.request("/sources/" + source.id + "/history", "alice")
    ).json(),
  );
  assert.ok(success.items.some((item) => item.state === "succeeded"));
  const next = await (
    await f.request("/sources", "alice", "POST", {
      name: "Cancelled source",
      kind: "subscription_url",
      url: url + "&second=1",
    })
  ).json();
  const impact = await (
    await f.request("/sources/" + next.id + "/impact", "alice")
  ).json();
  assert.equal(
    (
      await f.request(
        "/sources/" + next.id + "/lifecycle",
        "alice",
        "PUT",
        { action: "pause_refresh", impact_token: impact.impact_token },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const cancelled = sourceHistoryResponseSchema.parse(
    await (await f.request("/sources/" + next.id + "/history", "alice")).json(),
  );
  assert.ok(cancelled.items.some((item) => item.state === "cancelled"));
});
const node: ManualNode = {
  name: "Original",
  protocol: "ss",
  server: "edge.example.invalid",
  port: 443,
  password: "synthetic-node-secret",
  cipher: "aes-128-gcm",
  udp: true,
};
test("node capacity is enforced without committing another snapshot", async (t) => {
  const f = await circleFixture(t),
    s = await create(
      f,
      Array.from({ length: 100 }, (_, i) => ({
        ...node,
        name: "Node " + i,
        server: "edge" + i + ".example.invalid",
      })),
    );
  const r = await f.request(
    "/sources/" + s.id + "/nodes",
    "alice",
    "POST",
    { node: { ...node, server: "extra.example.invalid" } },
    { "If-Match": '"1"' },
  );
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.code, "source_node_limit");
  assert.equal((await current(f, s.id)).nodes.length, 100);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_snapshots WHERE source_id=?")
      .bind(s.id)
      .first())!.n,
    1,
  );
});
async function create(f: Fixture, nodes = [node]) {
  const r = await f.request("/sources", "alice", "POST", {
    name: "Manual source",
    kind: "manual",
    nodes,
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
  });
  assert.equal(r.status, 201, await r.clone().text());
  return sourceSchema.parse(await r.json());
}
async function current(f: Fixture, id: string) {
  return sourceSchema.parse(
    await (await f.request("/sources/" + id, "alice")).json(),
  );
}
async function preview(f: Fixture, id: string, nodeId: string, who = "alice") {
  const r = await f.request(
    "/sources/" + id + "/nodes/" + nodeId + "/impact",
    who,
  );
  assert.equal(r.status, 200, await r.clone().text());
  return sourceNodeImpactSchema.parse(await r.json());
}
async function subscription(
  f: Fixture,
  id: string,
  who = "alice",
  ids?: string[],
  name = "Private subscription",
) {
  const r = await f.request("/subscriptions", who, "POST", {
    name,
    target: "clash-meta",
    inputs: [
      {
        source_id: id,
        required: true,
        selector: ids ? { mode: "fixed", node_ids: ids } : { mode: "all" },
      },
    ],
  });
  assert.equal(r.status, 201, await r.clone().text());
  return r.json() as Promise<{ id: string }>;
}
async function actor(f: Fixture): Promise<Principal> {
  return {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
}
async function stored(f: Fixture, source: Awaited<ReturnType<typeof current>>) {
  const row = await f.db
    .prepare("SELECT sealed_nodes FROM source_snapshots WHERE id=?")
    .bind(source.snapshot_id)
    .first<{ sealed_nodes: string }>();
  return JSON.parse(
    await unseal(
      f.env.DATA_ENCRYPTION_KEY,
      row!.sealed_nodes,
      JSON.stringify(["source", source.id, source.snapshot_id]),
    ),
  ) as (ManualNode & { id: string })[];
}

test("owner settings exclude passwords; renaming preserves the saved password, node identity and other nodes", async (t) => {
  const f = await circleFixture(t),
    s = await create(f, [
      node,
      { ...node, name: "Other", server: "other.example.invalid" },
    ]),
    id = s.nodes[0].id;
  const settings = await f.request(
    "/sources/" + s.id + "/nodes/" + id,
    "alice",
  );
  const text = await settings.text();
  assert.ok(!text.includes("password"));
  assert.ok(!text.includes(node.password));
  const view = sourceNodeResponseSchema.parse(JSON.parse(text));
  assert.equal(view.node.server, node.server);
  assert.equal(
    (await f.request("/sources/" + s.id + "/nodes/" + id, "bob")).status,
    403,
  );
  const impact = await preview(f, s.id, id);
  const updated = await f.request(
    "/sources/" + s.id + "/nodes/" + id,
    "alice",
    "PUT",
    {
      node: { ...view.node, name: "Renamed" },
      impact_token: impact.impact_token,
    },
    { "If-Match": '"1"' },
  );
  assert.equal(updated.status, 200, await updated.clone().text());
  assert.equal((await updated.json()).node_id, id);
  const next = await current(f, s.id),
    nodes = await stored(f, next);
  assert.equal(nodes[0].password, node.password);
  assert.equal(nodes[0].name, "Renamed");
  assert.equal(nodes[1].id, s.nodes[1].id);
  const blank = await f.request(
    "/sources/" + s.id + "/nodes/" + id,
    "alice",
    "PUT",
    { node: { ...view.node, password: "" }, impact_token: impact.impact_token },
    { "If-Match": '"2"' },
  );
  assert.equal(blank.status, 400);
  assert.ok(!(await blank.text()).includes(node.password));
});

test("per-node impact separates all/fixed references and connection changes invalidate old fixed identities without touching other nodes", async (t) => {
  const f = await circleFixture(t, {
      runtime: true,
      origin: "http://127.0.0.1:8788",
      ipMode: "local",
    }),
    s = await create(f, [
      node,
      { ...node, name: "Other", server: "other.example.invalid" },
    ]);
  const all = await subscription(f, s.id),
    fixed = await subscription(
      f,
      s.id,
      "bob",
      [s.nodes[0].id],
      "Hidden Bob name",
    );
  await subscription(f, s.id, "bob", [s.nodes[1].id], "Unrelated node name");
  const impact = await preview(f, s.id, s.nodes[0].id);
  assert.equal(impact.all_subscriptions, 1);
  assert.equal(impact.fixed_subscriptions, 1);
  assert.equal(impact.active_subscriptions, 2);
  assert.deepEqual(
    impact.own_subscriptions.map((s) => s.id),
    [all.id],
  );
  assert.ok(!JSON.stringify(impact).includes("Hidden Bob"));
  assert.ok(!JSON.stringify(impact).includes("Unrelated"));
  const view = sourceNodeResponseSchema.parse(
    await (
      await f.request("/sources/" + s.id + "/nodes/" + s.nodes[0].id, "alice")
    ).json(),
  );
  const r = await f.request(
    "/sources/" + s.id + "/nodes/" + s.nodes[0].id,
    "alice",
    "PUT",
    {
      node: { ...view.node, password: "synthetic-rotated" },
      impact_token: impact.impact_token,
    },
    { "If-Match": '"1"' },
  );
  assert.equal(r.status, 200, await r.clone().text());
  const result = sourceNodeChangedSchema.parse(await r.json());
  assert.notEqual(result.node_id, s.nodes[0].id);
  assert.equal((await current(f, s.id)).nodes[1].id, s.nodes[1].id);
  for (const [sub, who, status] of [
    [all, "alice", 200],
    [fixed, "bob", 409],
  ] as const) {
    const link = await (
      await f.request("/subscriptions/" + sub.id + "/link", who)
    ).json();
    const download = await f.request(
      new URL(link.url).pathname.replace("/api/v1", ""),
      "none",
    );
    assert.equal(download.status, status);
    if (status === 200)
      assert.ok((await download.text()).includes("synthetic-rotated"));
    else assert.ok(!(await download.text()).includes("synthetic-rotated"));
  }
});

test("add is atomic and idempotent, rejects duplicates and supports a saved empty source after deleting the last node", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    h = { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() },
    body = { node: { ...node, name: "Added", server: "new.example.invalid" } };
  const added = await f.request(
    "/sources/" + s.id + "/nodes",
    "alice",
    "POST",
    body,
    h,
  );
  assert.equal(added.status, 201, await added.clone().text());
  const result = sourceNodeChangedSchema.parse(await added.json());
  assert.deepEqual(
    await (
      await f.request("/sources/" + s.id + "/nodes", "alice", "POST", body, h)
    ).json(),
    result,
  );
  assert.equal((await current(f, s.id)).nodes.length, 2);
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/nodes",
        "alice",
        "POST",
        { node: { ...node, name: "Duplicate" } },
        { "If-Match": '"2"' },
      )
    ).status,
    400,
  );
  assert.equal((await current(f, s.id)).nodes.length, 2);
  for (const id of [s.nodes[0].id, result.node_id]) {
    const p = await preview(f, s.id, id);
    const r = await f.request(
      "/sources/" + s.id + "/nodes/" + id,
      "alice",
      "DELETE",
      { impact_token: p.impact_token },
      { "If-Match": '"' + p.revision + '"' },
    );
    assert.equal(r.status, 200, await r.clone().text());
  }
  assert.equal((await current(f, s.id)).nodes.length, 0);
  const restored = await f.request(
    "/sources/" + s.id + "/nodes",
    "alice",
    "POST",
    { node },
    { "If-Match": '"4"' },
  );
  assert.equal(restored.status, 201, await restored.clone().text());
  assert.equal((await current(f, s.id)).nodes.length, 1);
});

test("node updates recheck dependencies in the final write and keep snapshot and receipts unchanged on conflicts", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    sub = await subscription(f, s.id),
    p = await preview(f, s.id, s.nodes[0].id),
    service = new SourceNodeService(f.env, await actor(f));
  const replace = service.repo.replace.bind(service.repo);
  t.mock.method(
    service.repo,
    "replace",
    async (...args: Parameters<typeof replace>) => {
      await f.db
        .prepare(
          "UPDATE subscriptions SET revision=revision+1,status='paused' WHERE id=?",
        )
        .bind(sub.id)
        .run();
      return replace(...args);
    },
  );
  const { password: _password, ...settings } = node;
  await assert.rejects(
    () =>
      service.updateNode(
        s.id,
        s.nodes[0].id,
        1,
        { ...settings, name: "Do not save" },
        p.impact_token,
      ),
    { code: "revision_conflict" },
  );
  const after = await current(f, s.id);
  assert.equal(after.revision, 1);
  assert.equal(after.snapshot_id, s.snapshot_id);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_snapshots WHERE source_id=?")
      .bind(s.id)
      .first())!.n,
    1,
  );
});

test("scoped Keys, revocation during settings reads, and source kind/archive guards protect node operations", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    p = await preview(f, s.id, s.nodes[0].id);
  const key = await f.createKey("alice", ["sources:read"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  const limited = await preview(f, s.id, s.nodes[0].id, key.token);
  assert.deepEqual(limited.own_subscriptions, []);
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/nodes",
        key.token,
        "POST",
        { node: { ...node, server: "new.example.invalid" } },
        { "If-Match": '"1"' },
      )
    ).status,
    403,
  );
  const principal: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    created_at: 100,
    key_id: key.key.id,
    scopes: ["sources:read"],
    policy: {
      ...f.policy,
      sources: { existing_ids: [s.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: false },
    },
  };
  const service = new SourceNodeService(f.env, principal),
    snapshot = service.repo.snapshot.bind(service.repo);
  t.mock.method(
    service.repo,
    "snapshot",
    async (...args: Parameters<typeof snapshot>) => {
      const result = await snapshot(...args);
      await f.db
        .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
        .bind(key.key.id)
        .run();
      return result;
    },
  );
  await assert.rejects(() => service.getNode(s.id, s.nodes[0].id), {
    code: "revision_conflict",
  });
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/nodes/" + s.nodes[0].id + "/impact",
        "bob",
      )
    ).status,
    403,
  );
  await f.db
    .prepare(
      "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
    )
    .bind(s.id)
    .run();
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/nodes/" + s.nodes[0].id,
        "alice",
        "DELETE",
        { impact_token: p.impact_token },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  const remote = sourceSchema.parse(
    await (
      await f.request("/sources", "alice", "POST", {
        name: "URL",
        kind: "subscription_url",
        url: "https://upstream.example.invalid/sub?token=synthetic",
      })
    ).json(),
  );
  assert.equal(
    (
      await f.request(
        "/sources/" + remote.id + "/nodes",
        "alice",
        "POST",
        { node },
        { "If-Match": '"1"' },
      )
    ).status,
    400,
  );
});

test("source history has stable pagination, safe operation/sync summaries and owner-only scope", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    time = "2026-11-02T00:00:00.000Z";
  await f.db.batch(
    Array.from({ length: 60 }, () =>
      f.db
        .prepare(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,'source.node_updated',?,?)",
        )
        .bind(crypto.randomUUID(), f.ids.alice, s.id, time),
    ),
  );
  const first = await f.request("/sources/" + s.id + "/history", "alice");
  assert.equal(first.status, 200, await first.clone().text());
  const a = sourceHistoryResponseSchema.parse(await first.json());
  assert.equal(a.items.length, 50);
  assert.ok(a.next_cursor);
  const b = sourceHistoryResponseSchema.parse(
    await (
      await f.request(
        "/sources/" + s.id + "/history?cursor=" + a.next_cursor,
        "alice",
      )
    ).json(),
  );
  assert.equal(new Set([...a.items, ...b.items].map((r) => r.id)).size, 61);
  assert.equal(b.next_cursor, null);
  assert.equal(
    (await f.request("/sources/" + s.id + "/history", "bob")).status,
    403,
  );
  assert.ok(!JSON.stringify([...a.items, ...b.items]).includes(node.password));
  assert.equal(
    (await f.request("/sources/" + s.id + "/history?cursor=invalid", "alice"))
      .status,
    400,
  );
  const spec = await (await f.request("/openapi.json", "none")).json();
  assert.equal(
    spec.paths["/api/v1/sources/{id}/nodes/{nodeId}"].put.operationId,
    "updateSourceNode",
  );
  assert.ok(
    spec.paths["/api/v1/sources/{id}/nodes"].post.parameters.some(
      (p: { name: string }) => p.name === "Idempotency-Key",
    ),
  );
  const safeNodeSchema = JSON.stringify(spec.components.schemas.SourceNode);
  for (const secretField of ["password", "plugin_password", "obfs_password"]) {
    assert.ok(
      !safeNodeSchema.includes(JSON.stringify(secretField) + ":"),
      "SourceNode must not declare credential field " + secretField,
    );
  }
  assert.ok(safeNodeSchema.includes('"plugin_password_configured":'));
});
