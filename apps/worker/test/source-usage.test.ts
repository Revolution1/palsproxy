import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceUsageRepository } from "../src/repositories/source-usage.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
import { sourceUsageMemberSchema } from "@palsproxy/contracts";
import { SourceUsageService } from "../src/services/source-usage.ts";

test("usage contract rejects private fields and invented download times", () => {
  const row = {
    member_id: crypto.randomUUID(),
    display_name: "Member",
    active_subscriptions: 1,
    paused_subscriptions: 0,
    distribution_count: 0,
    first_distributed_at: null,
    last_distributed_at: null,
  };
  const valid = {
    is_excluded: false,
    ...row,
    current_access: "available",
    access_reason: "available",
    authorization: { kind: "owner" },
  };
  assert.equal(sourceUsageMemberSchema.safeParse(valid).success, true);
  assert.equal(
    sourceUsageMemberSchema.safeParse({
      ...valid,
      authorization: { kind: "none" },
    }).success,
    false,
  );
  assert.equal(
    sourceUsageMemberSchema.safeParse({ ...valid, is_excluded: true }).success,
    false,
  );
  assert.equal(
    sourceUsageMemberSchema.safeParse({
      ...valid,
      email: "private@example.invalid",
    }).success,
    false,
  );
  assert.equal(
    sourceUsageMemberSchema.safeParse({ ...valid, first_distributed_at: 1 })
      .success,
    false,
  );
  assert.equal(
    sourceUsageMemberSchema.safeParse({ ...valid, distribution_count: 1 })
      .success,
    false,
  );
  assert.equal(
    sourceUsageMemberSchema.safeParse({
      ...valid,
      distribution_count: 1,
      first_distributed_at: 2,
      last_distributed_at: 1,
    }).success,
    false,
  );
});

test("distribution aggregates preserve first time and roll back stale source writes", async (t) => {
  const f = await circleFixture(t);
  const response = await f.request("/sources", "alice", "POST", {
    name: "Usage",
    kind: "manual",
    nodes: [
      {
        name: "Test",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-test",
      },
    ],
  });
  assert.equal(response.status, 201);
  const source = await response.json();
  const repo = new SourceUsageRepository(f.env.DB);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const group = await repo.group(source.id);
  const graph = await repo.accountGraph([group!.id]);
  const admission = {
    revision: graph.revision,
    groups: graph.accounts.get(group!.id)!,
  };
  const sources = [{ id: source.id, revision: source.revision }];
  await repo.recordDistribution(p, sources, admission, 100);
  await repo.recordDistribution(p, sources, admission, 90);
  await assert.rejects(() =>
    repo.recordDistribution(
      p,
      [{ id: source.id, revision: source.revision + 1 }],
      admission,
      110,
    ),
  );
  const row = await repo
    .statement(
      "SELECT * FROM source_usage_summaries WHERE source_id=?",
      source.id,
    )
    .first<any>();
  assert.equal(row.member_id, f.ids.alice);
  assert.equal(row.first_distributed_at, 90);
  assert.equal(row.last_distributed_at, 100);
  assert.equal(row.distribution_count, 2);
  const page = await repo.listDistribution(p, source.id);
  const http = await f.request(
    "/sources/" + source.id + "/usage",
    "alice",
    "GET",
  );
  assert.equal(http.status, 200);
  assert.equal(http.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(
    withoutObservationTime(await http.json()),
    withoutObservationTime(page),
  );
  assert.equal(
    (await f.request("/sources/" + source.id + "/usage", "owner", "GET"))
      .status,
    404,
  );
  assert.equal(
    (
      await f.request(
        "/sources/" + source.id + "/usage?cursor=invalid",
        "alice",
        "GET",
      )
    ).status,
    400,
  );
  const policy = {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
  };
  const ordinary = await f.createKey("alice", ["sources:read"], policy);
  assert.equal(
    (await f.request("/sources/" + source.id + "/usage", ordinary.token))
      .status,
    403,
  );
  const narrow = await f.createKey("alice", ["sharing:usage:read"]);
  assert.equal(
    (await f.request("/sources/" + source.id + "/usage", narrow.token)).status,
    404,
  );
  const usageKey = await f.createKey("alice", ["sharing:usage:read"], policy);
  const viaKey = await f.request(
    "/sources/" + source.id + "/usage",
    usageKey.token,
  );
  assert.equal(viaKey.status, 200);
  assert.deepEqual(
    withoutObservationTime(await viaKey.json()),
    withoutObservationTime(page),
  );
  await f.request(
    "/api-keys/" + usageKey.key.id + "/revoke",
    "alice",
    "POST",
    {},
  );
  assert.equal(
    (await f.request("/sources/" + source.id + "/usage", usageKey.token))
      .status,
    401,
  );
  assert.deepEqual(
    withoutObservationTime(
      await new SourceUsageService(f.env, p).list(source.id),
    ),
    withoutObservationTime(page),
  );
  await assert.rejects(
    () =>
      new SourceUsageService(f.env, {
        ...p,
        kind: "key",
        scopes: ["sources:read"],
      }).list(source.id),
    { code: "forbidden" },
  );
  await assert.rejects(
    () => new SourceUsageService(f.env, p).list(source.id, "invalid"),
    { code: "invalid_input" },
  );
  assert.equal(page.items.length, 1);
  assert.deepEqual(Object.keys(page.items[0]).sort(), [
    "access_reason",
    "active_subscriptions",
    "authorization",
    "current_access",
    "display_name",
    "distribution_count",
    "first_distributed_at",
    "is_excluded",
    "last_distributed_at",
    "member_id",
    "paused_subscriptions",
  ]);
  assert.equal(page.items[0].current_access, "available");
  assert.equal(page.items[0].authorization.kind, "owner");
  assert.equal(page.items[0].is_excluded, false);
  assert.equal(
    (await repo.listDistribution(p, source.id, p.id)).items.length,
    0,
  );
  for (const status of ["active", "paused"]) {
    const id = crypto.randomUUID();
    await repo
      .statement(
        "INSERT INTO subscriptions(id,owner_id,name,inputs,target,status,token_hash,sealed_token,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
        id,
        f.ids.bob,
        "private-name-never-return",
        JSON.stringify([
          { source_id: source.id, required: false, selector: { mode: "all" } },
        ]),
        "clash-meta",
        status,
        id,
        "synthetic",
        "2026-10-31",
        "2026-10-31",
      )
      .run();
  }
  const referenced = (await repo.listDistribution(p, source.id)).items.find(
    (r) => r.member_id === f.ids.bob,
  )!;
  assert.equal(referenced.active_subscriptions, 1);
  assert.equal(referenced.paused_subscriptions, 1);
  assert.equal(referenced.distribution_count, 0);
  assert.equal(referenced.current_access, "unavailable");
  assert.equal(referenced.first_distributed_at, null);
  assert.equal(referenced.last_distributed_at, null);
  assert.ok(!JSON.stringify(referenced).includes("private-name-never-return"));
  const bobAccess = async () =>
    (await repo.listDistribution(p, source.id)).items.find(
      (r) => r.member_id === f.ids.bob,
    )!;
  await repo
    .statement("UPDATE sources SET visibility='circle' WHERE id=?", source.id)
    .run();
  assert.equal((await bobAccess()).current_access, "available");
  await repo
    .statement(
      "UPDATE sources SET sharing=json_set(sharing,'$.excluded_member_ids',json(?)) WHERE id=?",
      JSON.stringify([f.ids.bob]),
      source.id,
    )
    .run();
  assert.equal((await bobAccess()).current_access, "unavailable");
  await repo
    .statement(
      "UPDATE sources SET sharing=json_set(sharing,'$.excluded_member_ids',json('[]')) WHERE id=?",
      source.id,
    )
    .run();
  await repo
    .statement("UPDATE members SET status='suspended' WHERE id=?", f.ids.bob)
    .run();
  assert.equal((await bobAccess()).current_access, "unavailable");
  assert.equal((await bobAccess()).active_subscriptions, 1);
  await repo
    .statement("UPDATE members SET status='active' WHERE id=?", f.ids.bob)
    .run();
  const groupId = crypto.randomUUID();
  await repo
    .statement(
      "INSERT INTO member_groups(id,name,created_by,created_at) VALUES(?,?,?,?)",
      groupId,
      "Usage group",
      f.ids.owner,
      "2026-10-31",
    )
    .run();
  await repo
    .statement(
      "INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)",
      groupId,
      f.ids.bob,
    )
    .run();
  await repo
    .statement("UPDATE sources SET visibility='groups' WHERE id=?", source.id)
    .run();
  assert.equal((await bobAccess()).current_access, "unavailable");
  await repo
    .statement(
      "INSERT INTO source_group_grants(source_id,group_id,member_id) VALUES(?,?,?)",
      source.id,
      groupId,
      f.ids.bob,
    )
    .run();
  assert.equal((await bobAccess()).current_access, "available");
  await repo
    .statement(
      "DELETE FROM member_group_members WHERE group_id=? AND member_id=?",
      groupId,
      f.ids.bob,
    )
    .run();
  assert.equal((await bobAccess()).current_access, "unavailable");
  await repo
    .statement(
      "INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)",
      groupId,
      f.ids.bob,
    )
    .run();
  await repo
    .statement("UPDATE member_groups SET status='archived' WHERE id=?", groupId)
    .run();
  assert.equal((await bobAccess()).current_access, "unavailable");
  assert.equal((await bobAccess()).active_subscriptions, 1);
  await repo
    .statement("UPDATE sources SET visibility='private' WHERE id=?", source.id)
    .run();
  const owner: Principal = {
    ...p,
    id: f.ids.owner,
    role: "owner",
    hash: await digest(f.cookies.owner.split("=")[1]),
  };
  await assert.rejects(() => repo.listDistribution(owner, source.id), {
    code: "not_found",
  });
  // A valid first write must roll back when a later source guard fails.
  await assert.rejects(
    () =>
      repo.recordDistribution(
        p,
        [...sources, { id: crypto.randomUUID(), revision: 1 }],
        admission,
        120,
      ),
    { code: "revision_conflict" },
  );
  assert.equal(
    (await repo.listDistribution(p, source.id)).items.find(
      (r) => r.member_id === p.id,
    )!.distribution_count,
    2,
  );
  await assert.rejects(
    () =>
      repo.listDistribution(
        { ...p, kind: "key", policy: undefined },
        source.id,
      ),
    { code: "not_found" },
  );
  await repo
    .statement(
      "UPDATE sessions SET revoked_at=? WHERE token_hash=?",
      130,
      p.hash,
    )
    .run();
  await assert.rejects(() => repo.listDistribution(p, source.id), {
    code: "not_found",
  });
  await assert.rejects(
    () => repo.recordDistribution(p, sources, admission, 140),
    { code: "revision_conflict" },
  );
  const unchanged = await repo
    .statement(
      "SELECT distribution_count FROM source_usage_summaries WHERE source_id=?",
      source.id,
    )
    .first<{ distribution_count: number }>();
  assert.equal(unchanged!.distribution_count, 2);
});
function withoutObservationTime(value: {
  observed_at: number;
  budget: { window_start: number; observed_at: number } | null;
}) {
  const { observed_at: _time, budget, ...rest } = value;
  if (!budget) return { ...rest, budget };
  const { window_start: _start, observed_at: _budgetTime, ...policy } = budget;
  return { ...rest, budget: policy };
}
