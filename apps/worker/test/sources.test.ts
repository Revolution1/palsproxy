import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  sourceSchema,
  sourcesResponseSchema,
  sourceCreateSchema,
} from "@palsproxy/contracts";
import { unseal } from "../src/crypto/secrets.ts";
import { SourceService } from "../src/services/sources.ts";
import { digest } from "../src/services/setup.ts";
const node = {
  name: "Synthetic SS",
  protocol: "ss",
  server: "edge.example.invalid",
  port: 443,
  cipher: "aes-128-gcm",
  password: "synthetic-node-password",
  udp: true,
};
const input = { name: "Private manual source", kind: "manual", nodes: [node] };
test("source records have an owner-only versioned command without changing sharing, nodes or status", async (t) => {
  const f = await circleFixture(t);
  const source = sourceSchema.parse(
    await (await f.request("/sources", "alice", "POST", input)).json(),
  );
  const path = `/sources/${source.id}/record`;
  const record = {
    monthly_cost: 12.5,
    currency: "USD",
    monthly_traffic_gb: 100,
    notes: "Synthetic record",
  };
  const headers = { "If-Match": `"${source.revision}"` };
  for (const who of ["owner", "admin", "bob"])
    assert.equal(
      (await f.request(path, who, "PUT", record, headers)).status,
      404,
    );
  const policy = {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  };
  const readKey = await f.createKey("alice", ["sources:read"], policy);
  assert.equal(
    (await f.request(path, readKey.token, "PUT", record, headers)).status,
    403,
  );
  const otherKey = await f.createKey("alice", ["sources:write"], {
    ...policy,
    sources: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (await f.request(path, otherKey.token, "PUT", record, headers)).status,
    403,
  );
  assert.equal(
    (
      await f.request(
        path,
        "alice",
        "PUT",
        { ...record, status: "archived" },
        headers,
      )
    ).status,
    400,
  );
  assert.equal((await f.request(path, "alice", "PUT", record)).status, 400);
  const key = await f.createKey("alice", ["sources:write"], policy);
  const result = await f.request(path, key.token, "PUT", record, headers);
  assert.equal(result.status, 200, await result.text());
  const updated = sourceSchema.parse(
    await (await f.request(`/sources/${source.id}`, "alice")).json(),
  );
  assert.deepEqual(updated.record, record);
  assert.deepEqual(
    { ...updated, record: source.record, revision: source.revision },
    source,
  );
  assert.equal(
    (await f.request(path, "alice", "PUT", source.record, headers)).status,
    409,
  );
  assert.equal(
    (
      await f.request(path, "alice", "PUT", source.record, {
        "If-Match": `"${updated.revision}"`,
      })
    ).status,
    200,
  );
  const current = sourceSchema.parse(await (await f.request('/sources/' + source.id, 'alice')).json());
  assert.equal((await f.request('/sources/' + source.id, 'alice', 'PATCH', { name: 'Metadata only', sharing: current.sharing, status: current.status }, { 'If-Match': '"' + current.revision + '"' })).status, 200);
  assert.deepEqual((await (await f.request('/sources/' + source.id, 'alice')).json()).record, current.record);
  const openapi = await (await f.request("/openapi.json", "alice")).json();
  const operation = openapi.paths["/api/v1/sources/{id}/record"].put;
  assert.equal(operation.operationId, "updateSourceRecord");
  assert.ok(
    operation.parameters.some((p: any) => p.name === "If-Match" && p.required),
  );
});
const editInput = (s: any, sharing = s.sharing) => ({
  name: s.name,
  sharing,
  record: s.record,
  status: s.status,
});
const change = async (
  f: Awaited<ReturnType<typeof circleFixture>>,
  s: any,
  sharing: any,
) => {
  const r = await f.request(
    "/sources/" + s.id,
    "alice",
    "PATCH",
    editInput(s, sharing),
    { "If-Match": '"' + s.revision + '"' },
  );
  assert.equal(r.status, 200, await r.text());
  return await (await f.request("/sources/" + s.id, "alice")).json();
};
test("manual source creates one encrypted immutable snapshot under concurrent retries; metadata never reveals connection secrets", async (t) => {
  const f = await circleFixture(t),
    h = { "Idempotency-Key": crypto.randomUUID() };
  const rs = await Promise.all([
    f.request("/sources", "alice", "POST", input, h),
    f.request("/sources", "alice", "POST", input, h),
  ]);
  assert.deepEqual(
    rs.map((r) => r.status),
    [201, 201],
  );
  const s = sourceSchema.parse(await rs[0].json());
  assert.deepEqual(await rs[1].json(), s);
  assert.equal(s.sharing.visibility, "private");
  assert.deepEqual(
    sourceSchema.parse(
      await (await f.request("/sources/" + s.id, "alice")).json(),
    ),
    s,
  );
  const listed = sourcesResponseSchema.parse(
    await (await f.request("/sources", "alice")).json(),
  );
  assert.deepEqual(listed.items, [s]);
  const rows = await f.db.prepare("SELECT * FROM source_snapshots").all();
  assert.equal(rows.results.length, 1);
  const persisted = JSON.stringify(rows.results);
  assert.ok(!persisted.includes(node.password));
  assert.ok(!persisted.includes(node.server));
  const stored = JSON.parse(
    await unseal(
      f.env.DATA_ENCRYPTION_KEY,
      String(rows.results[0].sealed_nodes),
      JSON.stringify(["source", s.id, s.snapshot_id]),
    ),
  );
  assert.equal(stored[0].password, node.password);
  assert.ok(!JSON.stringify(s).includes(node.password));
  assert.ok(!JSON.stringify(s).includes(node.server));
  for (const who of ["owner", "admin", "bob"]) {
    assert.equal((await f.request("/sources/" + s.id, who)).status, 404);
    assert.equal(
      (await (await f.request("/sources", who)).json()).items.length,
      0,
    );
  }
  assert.equal(
    (
      await f.request(
        "/sources",
        "alice",
        "POST",
        { ...input, name: "Changed" },
        h,
      )
    ).status,
    409,
  );
  const receipt = await f.db
    .prepare("SELECT * FROM operation_receipts WHERE resource_kind='source'")
    .first();
  assert.notEqual(
    receipt!.request_hash,
    await digest(JSON.stringify(sourceCreateSchema.parse(input))),
  );
});
test("circle and approved-group sharing revoke immediately; new group members need explicit approval and exclusions override all grants", async (t) => {
  const f = await circleFixture(t);
  let s = await (await f.request("/sources", "alice", "POST", input)).json();
  s = await change(f, s, {
    visibility: "circle",
    groups: [],
    excluded_member_ids: [f.ids.bob],
  });
  assert.equal((await f.request("/sources/" + s.id, "admin")).status, 200);
  assert.equal((await f.request("/sources/" + s.id, "bob")).status, 404);
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Friends" })
  ).json();
  await f.request(
    "/groups/" + group.id + "/members",
    "owner",
    "PUT",
    { member_ids: [f.ids.bob] },
    { "If-Match": '"1"' },
  );
  s = await change(f, s, {
    visibility: "groups",
    groups: [{ id: group.id, revision: 2, member_ids: [f.ids.bob] }],
    excluded_member_ids: [],
  });
  assert.equal((await f.request("/sources/" + s.id, "bob")).status, 200);
  assert.equal((await f.request("/sources/" + s.id, "admin")).status, 404);
  await f.request(
    "/groups/" + group.id + "/members",
    "owner",
    "PUT",
    { member_ids: [f.ids.bob, f.ids.admin] },
    { "If-Match": '"2"' },
  );
  assert.equal((await f.request("/sources/" + s.id, "admin")).status, 404);
  const stale = await f.request(
    "/sources/" + s.id,
    "alice",
    "PATCH",
    editInput(s, {
      visibility: "groups",
      groups: [{ id: group.id, revision: 2, member_ids: [f.ids.admin] }],
    }),
    { "If-Match": '"' + s.revision + '"' },
  );
  assert.equal(stale.status, 409);
  s = await change(f, s, {
    visibility: "groups",
    groups: [
      { id: group.id, revision: 3, member_ids: [f.ids.bob, f.ids.admin] },
    ],
    excluded_member_ids: [f.ids.admin],
  });
  assert.equal((await f.request("/sources/" + s.id, "admin")).status, 404);
  await f.request(
    "/groups/" + group.id + "/members",
    "owner",
    "PUT",
    { member_ids: [f.ids.admin] },
    { "If-Match": '"3"' },
  );
  assert.equal((await f.request("/sources/" + s.id, "bob")).status, 404);
  s = await change(f, s, {
    visibility: "private",
    groups: [],
    excluded_member_ids: [],
  });
  assert.equal((await f.request("/sources/" + s.id, "admin")).status, 404);
});
test("node replacement preserves IDs on rename but rotates on credential change; stale edits leave no orphan snapshot", async (t) => {
  const f = await circleFixture(t);
  let s = await (await f.request("/sources", "alice", "POST", input)).json();
  const id = s.nodes[0].id,
    original = s.snapshot_id;
  const replace = (nodes: unknown, revision: number) =>
    f.request(
      "/sources/" + s.id + "/nodes",
      "alice",
      "PUT",
      { nodes },
      { "If-Match": '"' + revision + '"' },
    );
  assert.equal((await replace([{ ...node, name: "Renamed" }], 1)).status, 200);
  s = await (await f.request("/sources/" + s.id, "alice")).json();
  assert.equal(s.nodes[0].id, id);
  assert.notEqual(s.snapshot_id, original);
  assert.equal(
    (await replace([{ ...node, password: "synthetic-rotation" }], 1)).status,
    409,
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM source_snapshots").first())!
      .n,
    2,
  );
  assert.equal(
    (await replace([{ ...node, password: "synthetic-rotation" }], 2)).status,
    200,
  );
  s = await (await f.request("/sources/" + s.id, "alice")).json();
  assert.notEqual(s.nodes[0].id, id);
  assert.equal(
    (
      await f.request("/sources/" + s.id, "bob", "PATCH", editInput(s), {
        "If-Match": '"3"',
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id,
        "alice",
        "PATCH",
        { ...editInput(s), status: "archived" },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  assert.equal((await replace([node], 4)).status, 409);
});
test("API keys require explicit source IDs and creation/share scopes; old keys get no new authority", async (t) => {
  const f = await circleFixture(t),
    old = await f.createKey("alice", ["members:read"]);
  assert.equal((await f.request("/sources", old.token)).status, 403);
  const policy = {
    ...f.policy,
    sources: { existing_ids: [], allow_create: true },
  };
  const key = await f.createKey(
    "alice",
    ["sources:read", "sources:write"],
    policy,
  );
  const created = await f.request("/sources", key.token, "POST", input);
  assert.equal(created.status, 201);
  const s = await created.json();
  assert.equal((await f.request("/sources/" + s.id, key.token)).status, 200);
  assert.equal(
    (await (await f.request("/sources", key.token)).json()).items.length,
    1,
  );
  assert.equal(
    (
      await f.request(
        "/sources/" + s.id,
        key.token,
        "PATCH",
        editInput(s, { visibility: "circle", groups: [] }),
        { "If-Match": '"1"' },
      )
    ).status,
    403,
  );
  const readOnly = await f.createKey("bob", ["sources:read"]);
  await change(f, s, {
    visibility: "circle",
    groups: [],
    excluded_member_ids: [],
  });
  assert.equal(
    (await f.request("/sources/" + s.id, readOnly.token)).status,
    403,
  );
  const reader = await f.createKey("bob", ["sources:read"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  assert.equal((await f.request("/sources/" + s.id, reader.token)).status, 200);
  const share = await f.createKey("alice", ["sources:write", "sources:share"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  assert.equal(
    (
      await f.request("/sources/" + s.id, share.token, "PATCH", editInput(s), {
        "If-Match": '"2"',
      })
    ).status,
    200,
  );
  assert.equal((await f.request("/sources/" + s.id, reader.token)).status, 404);
});
test("invalid protocols, duplicate nodes, missing encryption and stale principals cannot leave partial sources", async (t) => {
  const f = await circleFixture(t);
  for (const body of [
    { ...input, nodes: [{ ...node, protocol: "unsupported" }] },
    { ...input, nodes: [{ ...node, plugin: "unimplemented" }] },
    { ...input, nodes: [node, { ...node, name: "Same connection" }] },
    { ...input, nodes: [{ ...node, server: "https://example.invalid/path" }] },
  ])
    assert.equal(
      (await f.request("/sources", "alice", "POST", body)).status,
      400,
    );
  delete f.env.DATA_ENCRYPTION_KEY;
  assert.equal(
    (await f.request("/sources", "alice", "POST", input)).status,
    503,
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM sources").first())!.n,
    0,
  );
  f.env.DATA_ENCRYPTION_KEY = "ab".repeat(32);
  const raw = f.cookies.alice.split("=")[1];
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(raw),
    created_at: 0,
  };
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE member_id=?")
    .bind(f.ids.alice)
    .run();
  await assert.rejects(() =>
    new SourceService(f.env, p).create(
      sourceCreateSchema.parse(input),
      crypto.randomUUID(),
    ),
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM sources").first())!.n,
    0,
  );
});

test("invalid approvals and full key resource policies roll back creation; owner suspension hides shared sources", async (t) => {
  const f = await circleFixture(t);
  const invalid = await f.request("/sources", "alice", "POST", {
    ...input,
    sharing: {
      visibility: "groups",
      groups: [
        { id: crypto.randomUUID(), revision: 1, member_ids: [f.ids.bob] },
      ],
    },
  });
  assert.equal(invalid.status, 409);
  const key = await f.createKey("alice", ["sources:write"], {
    ...f.policy,
    sources: {
      existing_ids: Array.from({ length: 100 }, () => crypto.randomUUID()),
      allow_create: true,
    },
  });
  assert.equal(
    (await f.request("/sources", key.token, "POST", input)).status,
    409,
  );
  for (const table of ["sources", "source_snapshots", "source_group_grants"])
    assert.equal(
      (await f.db.prepare("SELECT COUNT(*) AS n FROM " + table).first())!.n,
      0,
    );
  const created = await f.request("/sources", "alice", "POST", {
    ...input,
    sharing: { visibility: "circle", groups: [] },
  });
  assert.equal(created.status, 201);
  const s = await created.json();
  assert.equal((await f.request("/sources/" + s.id, "bob")).status, 200);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  assert.equal((await f.request("/sources/" + s.id, "bob")).status, 404);
  const discovery = await (await f.request("/capabilities")).json();
  assert.deepEqual(discovery.source_inputs.shadowsocks_plugins, ["obfs", "v2ray-plugin", "shadow-tls", "restls"]);
  assert.deepEqual(discovery.source_inputs.protocols, ["ss", "trojan", "vmess", "vless", "http", "socks", "anytls", "hysteria2", "tuic", "hysteria", "mieru", "naive"]);
  assert.deepEqual(discovery.client_targets, ["clash-meta", "sing-box", "surge"]);
  const spec = await (await f.request("/openapi.json")).json();
  assert.equal(
    spec.paths["/api/v1/sources"].post.responses["201"].content[
      "application/json"
    ].schema.$ref,
    "#/components/schemas/Source",
  );
  assert.ok(
    spec.paths["/api/v1/sources/{id}"].patch["x-additional-scope-conditions"][
      "sources:share"
    ],
  );
});

test("member share browsing filters owners without widening visibility or key resource grants", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const shared = await (
    await f.request("/sources", "alice", "POST", {
      ...input,
      name: "Alice shared",
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    })
  ).json();
  await f.request("/sources", "alice", "POST", input);
  await f.request("/sources", "bob", "POST", { ...input, name: "Bob own" });
  const path = "/sources?owner_id=" + f.ids.alice;
  const visible = await (await f.request(path, "bob")).json();
  assert.deepEqual(
    visible.items.map((s: any) => s.id),
    [shared.id],
  );
  assert(!JSON.stringify(visible).includes(node.password));
  assert.equal((await (await f.request(path, "owner")).json()).items.length, 1);
  assert.equal((await (await f.request(path, "alice")).json()).items.length, 2);
  assert.equal(
    (await f.request("/sources?owner_id=invalid", "bob")).status,
    400,
  );
  const key = await f.createKey("bob", ["sources:read"], {
    ...f.policy,
    sources: { existing_ids: [], allow_create: false },
  });
  assert.equal(
    (await (await f.request(path, key.token)).json()).items.length,
    0,
  );
  await change(f, shared, {
    visibility: "private",
    groups: [],
    excluded_member_ids: [],
  });
  assert.equal((await (await f.request(path, "bob")).json()).items.length, 0);
});
