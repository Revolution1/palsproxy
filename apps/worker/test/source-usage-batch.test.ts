import { SourceUsageReader } from "../src/repositories/source-usage-reader.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { manyGroupShares } from "./fixtures/group-impact-many.ts";
import { SourceUsageService } from "../src/services/source-usage.ts";
import { digest } from "../src/services/setup.ts";
import { sourceUsageBatchResponseSchema } from "@palsproxy/contracts";

test("batch summaries match full single-source totals for 50 sources and never expose recipients", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { sources } = await manyGroupShares(f, 50);
  for (const who of ["bob", "owner"]) {
    const response = await f.request("/subscriptions", who, "POST", {
      name: "Private subscription label",
      target: "clash-meta",
      inputs: [
        { source_id: sources[0].id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(response.status, 201);
  }
  for (let index = 1; index <= 55; index++) {
    const id = crypto.randomUUID();
    await f.db
      .prepare(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
      )
      .bind(
        id,
        `hidden${index}@example.invalid`,
        "Hidden recipient " + index,
        new Date().toISOString(),
      )
      .run();
    await f.db
      .prepare(
        "INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count) VALUES(?,?,1,?,1)",
      )
      .bind(sources[0].id, id, 1000 + index)
      .run();
  }
  const input = {
    sources: sources.map(({ id, revision }) => ({ id, revision })),
  };
  const response = await f.request(
    "/source-usage/summaries",
    "owner",
    "POST",
    input,
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const result = sourceUsageBatchResponseSchema.parse(await response.json());
  assert.equal(result.items.length, 50);
  const oversized = await f.request(
    "/source-usage/summaries",
    "owner",
    "POST",
    {
      sources: input.sources,
      padding: "x".repeat(8192),
    },
  );
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error.code, "request_too_large");
  const actor = {
    id: f.ids.owner,
    kind: "session" as const,
    role: "owner" as const,
    hash: await digest(f.cookies.owner.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new SourceUsageService(f.env, actor);
  const statement = (service.repo as SourceUsageReader).statement.bind(
    service.repo,
  );
  let statements = 0;
  (service.repo as SourceUsageReader).statement = (...args) => {
    statements++;
    return statement(...args);
  };
  const direct = await service.summaries(input);
  assert.equal(direct.items.length, 50);
  assert.ok(
    statements <= 25,
    "50 sources should use a bounded batch of SQL statements, received " +
      statements,
  );

  const first = result.items[0];
  assert.equal(first.summary.bound_members, 2);
  assert.equal(first.summary.total_members, 57);
  assert.equal(first.summary.distributed_members, 55);
  assert.equal(first.summary.last_distributed_at, 1055);
  const single = await (
    await f.request(`/sources/${sources[0].id}/usage`, "owner")
  ).json();
  assert.deepEqual(first.summary, single.summary);
  assert.equal(first.budget!.active_ip_count, single.budget.active_ip_count);
  assert.equal(result.items[49].summary.last_distributed_at, null);
  const text = JSON.stringify(result);
  for (const secret of [
    "Hidden recipient",
    "example.invalid",
    "Private subscription label",
    "synthetic-pagination",
    "member_id",
    "ip_key",
    "group_id",
  ])
    assert.equal(text.includes(secret), false, secret);
  assert.equal(
    (
      await f.request("/source-usage/summaries", "owner", "POST", {
        sources: [],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.request("/source-usage/summaries", "owner", "POST", {
        sources: [input.sources[0], input.sources[0]],
      })
    ).status,
    400,
  );
  assert.equal(
    (await f.request("/source-usage/summaries", "bob", "POST", input)).status,
    409,
  );
  const limited = await f.createKey("owner", ["sharing:usage:read"], {
    ...f.policy,
    sources: { existing_ids: [sources[0].id], allow_create: false },
  });
  assert.equal(
    (await f.request("/source-usage/summaries", limited.token, "POST", input))
      .status,
    409,
  );
  const allowed = await f.request(
    "/source-usage/summaries",
    limited.token,
    "POST",
    { sources: [input.sources[0]] },
  );
  assert.equal(allowed.status, 200);
  assert.deepEqual((await allowed.json()).items[0].summary, first.summary);
  const noScope = await f.createKey("owner", ["sources:read"], {
    ...f.policy,
    sources: { existing_ids: [sources[0].id], allow_create: false },
  });
  assert.equal(
    (
      await f.request("/source-usage/summaries", noScope.token, "POST", {
        sources: [input.sources[0]],
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request("/source-usage/summaries", "owner", "POST", {
        sources: [{ id: sources[0].id, revision: 999 }],
      })
    ).status,
    409,
  );
});

test("batch summary final transaction rejects changes after account observations", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { sources } = await manyGroupShares(f, 2);
  const actor = {
    id: f.ids.owner,
    kind: "session" as const,
    role: "owner" as const,
    hash: await digest(f.cookies.owner.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new SourceUsageService(f.env, actor);
  const read = (service.repo as SourceUsageReader).readSummaryBatch.bind(
    service.repo,
  );
  (service.repo as SourceUsageReader).readSummaryBatch = async (...args) => {
    await f.db
      .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
      .bind(sources[1].id)
      .run();
    return read(...args);
  };
  await assert.rejects(
    service.summaries({
      sources: sources.map(({ id, revision }) => ({ id, revision })),
    }),
    (error: any) => error.code === "revision_conflict",
  );
});

test("batch budgets include private account peers without exposing them and recheck key scopes", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { sources } = await manyGroupShares(f, 1);
  const privateSource = await (
    await f.request("/sources", "bob", "POST", {
      name: "Private peer must stay hidden",
      kind: "manual",
      nodes: [
        {
          name: "Private node",
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-pagination-0",
        },
      ],
    })
  ).json();
  const policy = await (
    await f.request(`/sources/${privateSource.id}/distribution`, "bob")
  ).json();
  const update = await f.request(
    `/sources/${privateSource.id}/distribution`,
    "bob",
    "PUT",
    { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
    { "If-Match": `"${policy.revision}"` },
  );
  assert.equal(update.status, 200);
  await f.db
    .prepare(
      "INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) VALUES(?,?,?)",
    )
    .bind(
      policy.id,
      "synthetic-hashed-observation",
      Math.floor(Date.now() / 1000),
    )
    .run();
  const input = {
    sources: sources.map(({ id, revision }) => ({ id, revision })),
  };
  const response = await f.request(
    "/source-usage/summaries",
    "owner",
    "POST",
    input,
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.items[0].budget.capacity, "full");
  assert.equal(result.items[0].budget.active_ip_count, 1);
  assert.equal(JSON.stringify(result).includes(privateSource.id), false);
  assert.equal(JSON.stringify(result).includes("synthetic-hashed"), false);
  const key = await f.createKey("owner", ["sharing:usage:read"], {
    ...f.policy,
    sources: { existing_ids: [sources[0].id], allow_create: false },
  });
  const service = new SourceUsageService(f.env, {
    id: f.ids.owner,
    kind: "key",
    role: "owner",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: Math.floor(Date.now() / 1000),
    scopes: ["sharing:usage:read"],
    policy: {
      ...f.policy,
      sources: { existing_ids: [sources[0].id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: false },
    },
  });
  const read = (service.repo as SourceUsageReader).readSummaryBatch.bind(
    service.repo,
  );
  (service.repo as SourceUsageReader).readSummaryBatch = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
      .bind(key.key.id)
      .run();
    return read(...args);
  };
  await assert.rejects(
    service.summaries(input),
    (error: any) => error.code === "revision_conflict",
  );
});

test("managed sources have no upstream budget and the batch operation is discoverable", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { MachineRepository } = await import("../src/repositories/machines.ts");
  const { NodeConfigService } = await import("../src/services/node-configs.ts");
  const actor = {
    id: f.ids.owner,
    role: "owner" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.owner.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const machine = crypto.randomUUID();
  await new MachineRepository(f.db).create(actor, machine, {
    name: "Managed summary server",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  await new NodeConfigService(f.env, actor).create(machine, 1, {
    name: "Managed node",
    settings: {
      protocol: "trojan",
      listen: "127.0.0.1",
      port: 8443,
      server: "example.invalid",
      server_port: 443,
      server_name: "example.invalid",
      certificate_ref: "main",
    },
    member_ids: [actor.id],
  });
  const source = await (await f.request("/sources/" + machine, "owner")).json();
  const response = await f.request("/source-usage/summaries", "owner", "POST", {
    sources: [{ id: source.id, revision: source.revision }],
  });
  assert.equal(response.status, 200);
  const summary = (await response.json()).items[0];
  assert.equal(summary.budget, null);
  assert.equal(summary.summary.node_count, 1);
  assert.equal(summary.summary.source_kind, "managed");
  const spec = await (await f.request("/openapi.json", "")).json();
  const operation = spec.paths["/api/v1/source-usage/summaries"].post;
  assert.equal(operation.operationId, "getSourceUsageSummaries");
  assert.ok(operation.requestBody);
});
