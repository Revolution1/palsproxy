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
  const activityKey = await f.createKey("alice");
  const restricted = activitySchema.parse(await (await f.request("/activity", activityKey.token)).json());
  assert.equal(restricted.items.find((item) => item.id === source.remote.sync.id)?.error_code, "source_http_error");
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
  // A full source can still be renamed in a single revision.
  const path = "/sources/" + s.id;
  const impact = await (await f.request(path + "/impact", "alice")).json();
  const renames = s.nodes.map(({ id, name }) => ({ id, name: "New " + name }));
  const batch = await f.request(path + "/nodes", "alice", "PATCH",
    { renames, impact_token: impact.impact_token }, { "If-Match": '"1"' });
  assert.equal(batch.status, 200);
  const renamed = await current(f, s.id);
  assert.equal(renamed.revision, 2);
  assert.deepEqual(renamed.nodes.map(({ id, name }) => ({ id, name })), renames);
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

test("member Keys, revocation during settings reads, and source kind/archive guards protect node operations", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    p = await preview(f, s.id, s.nodes[0].id);
  const key = await f.createKey("alice");
  const limited = await preview(f, s.id, s.nodes[0].id, key.token);
  assert.deepEqual(limited.own_subscriptions, p.own_subscriptions);
  const outsider = await f.createKey("bob");
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id + "/nodes",
        outsider.token,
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


  };
  const service = new SourceNodeService(f.env, principal),
    snapshot = service.repo.snapshot.bind(service.repo);
  t.mock.method(
    service.repo,
    "snapshot",
    async (...args: Parameters<typeof snapshot>) => {
      const result = await snapshot(...args);
      await f.db
        .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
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

test("batch rename preserves alias identities, credentials, hints and fixed references in one guarded write", async (t) => {
  const f = await circleFixture(t);
  const source = sourceSchema.parse(
    await (
      await f.request("/sources", "alice", "POST", {
        name: "Aliases",
        kind: "imported_nodes",
        nodes: [node, { ...node, name: "Alias" }, { ...node, name: "Other", port: 444 }],
        upstream_groups: [["Original", ["Japan"]]],
        sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      })
    ).json(),
  );
  const [a, b] = source.nodes;
  const path = "/sources/" + source.id;
  const metadata = { region: "JP", tags: ["fast"] };
  assert.equal(
    (
      await f.request(path + "/nodes/" + a.id + "/metadata", "alice", "PUT", metadata, {
        "If-Match": '"1"',
        "Idempotency-Key": crypto.randomUUID(),
      })
    ).status,
    200,
  );
  const before = await current(f, source.id);
  const inspect = async () => (await (await f.request(path + "/impact", "alice")).json()).impact_token;
  const swap = [
    { id: a.id, name: " Alias " },
    { id: b.id, name: "Original" },
  ];
  const write = (impact_token: string, renames: unknown = swap, who = "alice") =>
    f.request(path + "/nodes", who, "PATCH", { impact_token, renames }, { "If-Match": '"2"' });
  const stale = await inspect();
  await subscription(f, source.id, "bob", [a.id]);
  assert.equal((await write(stale)).status, 409);
  const token = await inspect();
  assert.equal((await write(token, swap, "bob")).status, 403);
  for (const invalid of [
    [],
    [swap[0], swap[0]],
    [swap[0]],
    [{ ...swap[0], name: " " }],
    [{ ...swap[0], name: "x".repeat(81) }],
    [{ ...swap[0], port: 99 }],
  ]) {
    assert.equal((await write(token, invalid)).status, 400);
  }
  assert.equal(
    (await write(token, [...swap, { id: crypto.randomUUID(), name: "Missing" }])).status,
    404,
  );
  assert.equal((await current(f, source.id)).snapshot_id, before.snapshot_id);
  const key = await f.createKey("alice");
  const saved = await write(token, swap, key.token);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.deepEqual(await saved.json(), { ok: true });
  assert.equal((await write(token)).status, 409);
  const after = await current(f, source.id);
  assert.equal(after.revision, before.revision + 1);
  const renamed = <T extends { name: string }>(row: T, i: number) =>
    i < 2 ? { ...row, name: swap[i].name.trim() } : row;
  assert.deepEqual(after.nodes, before.nodes.map(renamed));
  assert.deepEqual(await stored(f, after), (await stored(f, before)).map(renamed));
  assert.equal((await preview(f, source.id, a.id)).fixed_subscriptions, 1);
  const op = (await (await f.request("/openapi.json", "none")).json()).paths[
    "/api/v1/sources/{id}/nodes"
  ].patch;
  assert.equal(op.operationId, "renameSourceNodes");
  assert.ok(op.parameters.some((p: { name: string }) => p.name === "If-Match"));
});

test("paste update keeps owner rules private, checks references and replaces imported hints atomically", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const s = await create(f, [node, { ...node, name: "Old", port: 88 }]);
  const path = "/sources/" + s.id;
  const currentImpact = async () =>
    (await (await f.request(path + "/impact", "alice")).json()).impact_token;
  const readRules = async () => (await f.request(path + "/rename-rules", "alice")).json();
  const rule = { find: "Original", replacement: "New", prefix: "Site ", suffix: "", regex: false };
  const rename = { id: s.nodes[0].id, name: "Site New" };
  assert.equal(
    (
      await f.request(
        path + "/nodes",
        "alice",
        "PATCH",
        {
          impact_token: await currentImpact(),
          renames: [rename],
          rule,
        },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.deepEqual(await readRules(), { revision: 2, rules: [rule] });
  assert.equal((await f.request(path + "/rename-rules", "bob")).status, 403);
  assert.ok(!(await (await f.request(path, "bob")).text()).includes("replacement"));
  const write = (token: string, revision: number, extra = {}, who = "alice") =>
    f.request(
      path + "/nodes",
      who,
      "PUT",
      {
        kind: "imported_nodes",
        impact_token: token,
        nodes: [
          { ...node, name: rename.name },
          { ...node, port: 998, name: "Site Other" },
        ],
        upstream_names: ["Original", "Other"],
        upstream_groups: [["Original", ["Fresh"]]],
        ...extra,
      },
      { "If-Match": '"' + revision + '"' },
    );
  const stale = await currentImpact();
  const sub = await subscription(f, s.id, "alice", [rename.id]);
  assert.equal((await write(stale, 2)).status, 409);
  const token = await currentImpact();
  assert.equal((await write(token, 2, {}, "bob")).status, 403);
  assert.equal((await write(token, 2, { upstream_names: [] })).status, 400);
  assert.equal((await write(token, 2, { nodes: [node, node] })).status, 400);
  assert.equal((await current(f, s.id)).revision, 2);
  const accepted = await write(token, 2);
  assert.equal(accepted.status, 200, await accepted.clone().text());
  assert.equal((await write(token, 2)).status, 409);
  const after = await current(f, s.id);
  assert.deepEqual(
    after.nodes.map((n) => n.name),
    ["Site New", "Site Other"],
  );
  assert.equal(after.nodes[0].id, rename.id);
  assert.notEqual(after.nodes[1].id, s.nodes[1].id);
  assert.deepEqual(after.nodes[0].upstream_groups, ["Fresh"]);
  assert.deepEqual(await readRules(), { revision: 3, rules: [rule] });
  const result = await f.request(
    "/subscriptions/" + sub.id + "/configuration-preview",
    "alice",
    "POST",
    { target: "uri" },
  );
  assert.equal(result.status, 200);
  assert.match((await result.json()).text, /#Site%20New/);
  assert.equal((await write(await currentImpact(), 3, { clear_rename_rules: true })).status, 200);
  assert.deepEqual(await readRules(), { revision: 4, rules: [] });
  const spec = await (await f.request("/openapi.json", "none")).json();
  assert.equal(spec.paths["/api/v1/sources/{id}/rename-rules"].get.operationId, "getSourceRenameRules");
});
