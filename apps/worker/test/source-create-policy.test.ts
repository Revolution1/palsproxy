import test from "node:test";
import assert from "node:assert/strict";
import {
  sourceCreateSchema,
  sourceSchema,
  distributionStatusSchema,
} from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceService } from "../src/services/sources.ts";
import { DistributionAdmission } from "../src/services/distribution-admission.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
type Fixture = Awaited<ReturnType<typeof circleFixture>>;
const input = {
  name: "Creation policy",
  kind: "manual",
  nodes: [
    {
      name: "Node",
      protocol: "ss",
      server: "edge.example.invalid",
      port: 443,
      cipher: "aes-128-gcm",
      password: "synthetic-create-policy",
    },
  ],
};
const policy = { enabled: true, max_unique_ips: 5, window_seconds: 21600 };
async function create(
  f: Fixture,
  body: unknown,
  who = "alice",
  headers: Record<string, string> = {},
) {
  const response = await f.request("/sources", who, "POST", body, headers);
  assert.equal(response.status, 201, await response.clone().text());
  return sourceSchema.parse(await response.json());
}
async function status(f: Fixture, id: string, who = "alice") {
  return distributionStatusSchema.parse(
    await (await f.request(`/sources/${id}/distribution`, who)).json(),
  );
}
test("manual and saved URL sources atomically initialize optional policies while sharing stays private by default", async (t) => {
  const f = await circleFixture(t);
  for (const body of [
    { ...input, distribution: policy },
    {
      name: "Pending upstream",
      kind: "subscription_url",
      url: "https://upstream.example.invalid/sub?token=synthetic-hidden",
      distribution: { ...policy, max_unique_ips: 3 },
    },
  ]) {
    const source = await create(f, body);
    assert.equal(source.sharing.visibility, "private");
    assert.equal((await f.request(`/sources/${source.id}`, "bob")).status, 404);
    const budget = await status(f, source.id);
    assert.equal(budget.enabled, true);
    assert.equal(budget.max_unique_ips, body.distribution.max_unique_ips);
    assert.equal(budget.window_seconds, 21600);
    assert.ok(!JSON.stringify(source).includes("synthetic-hidden"));
    if (source.kind === "subscription_url") {
      assert.equal(source.remote?.sync?.state, "queued");
      assert.equal(source.nodes.length, 0);
    }
  }
});
test("invalid policy inputs fail before source creation and errors expose field paths without echoing values", async (t) => {
  const f = await circleFixture(t);
  for (const distribution of [
    null,
    { ...policy, max_unique_ips: 0 },
    { ...policy, max_unique_ips: 1.5 },
    { ...policy, window_seconds: 299 },
    { ...policy, unknown: "synthetic-secret-value" },
  ]) {
    const response = await f.request("/sources", "alice", "POST", {
      ...input,
      distribution,
    });
    assert.equal(response.status, 400);
    const error = await response.json();
    assert.ok(
      error.error.fields.some(
        (f: { path: string[] }) => f.path[0] === "distribution",
      ),
    );
    assert.ok(!JSON.stringify(error).includes("synthetic-secret-value"));
  }
  for (const table of [
    "sources",
    "source_snapshots",
    "source_limit_groups",
    "source_sync_jobs",
    "operation_receipts",
  ])
    assert.equal(
      await f.db
        .prepare(
          `SELECT COUNT(*) n FROM ${table} ${table === "operation_receipts" ? "WHERE resource_kind='source'" : ""}`,
        )
        .first("n"),
      0,
    );
});
test("duplicate-account creation keeps the strictest policy and union of prior IPs, even when a new policy is weaker", async (t) => {
  const f = await circleFixture(t);
  const a = await create(f, {
    ...input,
    distribution: { ...policy, max_unique_ips: 2 },
  });
  const p: Principal = {
    id: f.ids.alice,
    kind: "session",
    role: "member",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 0,
  };
  await new DistributionAdmission(f.env).reserve(
    p,
    [{ id: a.id, revision: 1 }],
    "198.51.100.5",
  );
  const b = await create(f, {
    ...input,
    name: "Stricter duplicate",
    distribution: { ...policy, max_unique_ips: 1 },
  });
  const c = await create(f, {
    ...input,
    name: "Weaker duplicate",
    distribution: { enabled: false, max_unique_ips: 20, window_seconds: 300 },
  });
  for (const id of [a.id, b.id, c.id]) {
    const budget = await status(f, id);
    assert.equal(budget.enabled, true);
    assert.equal(budget.max_unique_ips, 1);
    assert.equal(budget.window_seconds, 21600);
    assert.equal(budget.active_ip_count, 1);
    assert.equal(budget.sources.length, 3);
  }
});
test("cross-owner account policy remains stricter without giving access to the other owner's private source", async (t) => {
  const f = await circleFixture(t);
  const foreign = await create(
    f,
    {
      ...input,
      name: "Private foreign source",
      distribution: { ...policy, max_unique_ips: 1, window_seconds: 86400 },
    },
    "bob",
  );
  const own = await create(f, {
    ...input,
    distribution: { ...policy, max_unique_ips: 8, window_seconds: 300 },
  });
  const budget = await status(f, own.id);
  assert.equal(budget.max_unique_ips, 8);
  assert.equal(budget.effective_policy.max_unique_ips, 1);
  assert.equal(budget.effective_policy.window_seconds, 86400);
  assert.deepEqual(
    budget.sources.map((s) => s.id),
    [own.id],
  );
  assert.ok(!JSON.stringify(budget).includes(foreign.id));
  assert.equal(
    (await f.request(`/sources/${foreign.id}`, "alice")).status,
    404,
  );
});
test("creation keys need policy scope only when a policy is supplied, and replays cannot create extra policies or reset them", async (t) => {
  const f = await circleFixture(t),
    resources = {
      ...f.policy,
      sources: { existing_ids: [], allow_create: true },
    };
  const write = await f.createKey("alice", ["sources:write"], resources);
  assert.equal(
    (
      await f.request("/sources", write.token, "POST", {
        ...input,
        distribution: policy,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request("/sources", write.token, "POST", {
        ...input,
        distribution: { ...policy, enabled: false },
      })
    ).status,
    403,
  );
  const plain = await create(f, input, write.token);
  assert.equal((await status(f, plain.id)).enabled, false);
  const key = await f.createKey(
      "alice",
      ["sources:write", "sources:policy"],
      resources,
    ),
    requestKey = crypto.randomUUID();
  const body = {
    name: "Limited upstream",
    kind: "subscription_url",
    url: "https://unique.example.invalid/sub?token=synthetic-policy",
    distribution: policy,
  };
  const results = await Promise.all(
    [0, 1].map(() =>
      create(f, body, key.token, { "Idempotency-Key": requestKey }),
    ),
  );
  assert.equal(results[0].id, results[1].id);
  const budget = await status(f, results[0].id);
  assert.equal(budget.enabled, true);
  assert.equal(budget.revision, 1);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM source_sync_jobs WHERE source_id=?")
      .bind(results[0].id)
      .first("n"),
    1,
  );
  assert.equal(
    (
      await f.request(
        "/sources",
        key.token,
        "POST",
        { ...body, distribution: { ...policy, max_unique_ips: 4 } },
        { "Idempotency-Key": requestKey },
      )
    ).status,
    409,
  );
});
test("revoking policy scope between preparation and creation rolls back source, policy, task and receipt", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("alice", ["sources:write", "sources:policy"], {
      ...f.policy,
      sources: { existing_ids: [], allow_create: true },
    });
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: 0,
    scopes: ["sources:write", "sources:policy"],
    policy: {
      ...f.policy,
      sources: { existing_ids: [], allow_create: true },
      subscriptions: { existing_ids: [], allow_create: false },
      machines: { existing_ids: [], allow_create: false },
      recipes: { existing_ids: [], allow_create: false },
    },
  };
  const service = new SourceService(f.env, p),
    original = service.repo.create.bind(service.repo);
  service.repo.create = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET scopes='[\"sources:write\"]' WHERE id=?")
      .bind(key.key.id)
      .run();
    return original(...args);
  };
  await assert.rejects(
    service.create(
      sourceCreateSchema.parse({
        name: "Pending policy",
        kind: "subscription_url",
        url: "https://example.invalid/sub",
        distribution: policy,
      }),
      crypto.randomUUID(),
    ),
    { code: "revision_conflict" },
  );
  for (const table of [
    "sources",
    "source_snapshots",
    "source_limit_groups",
    "source_sync_jobs",
    "operation_receipts",
  ])
    assert.equal(
      await f.db
        .prepare(
          `SELECT COUNT(*) n FROM ${table} ${table === "operation_receipts" ? "WHERE resource_kind='source'" : ""}`,
        )
        .first("n"),
      0,
    );
});
