import { SourceUsageReader } from "../src/repositories/source-usage-reader.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  sourceSchema,
  sourceUsageResponseSchema,
  type Source,
  type SourceUsageResponse,
} from "@palsproxy/contracts";
import { SourceUsageService } from "../src/services/source-usage.ts";
import { DistributionAdmission } from "../src/services/distribution-admission.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

type Fixture = Awaited<ReturnType<typeof circleFixture>>;
async function source(
  f: Fixture,
  who = "alice",
  password = "synthetic-usage-details",
) {
  const response = await f.request("/sources", who, "POST", {
    name: who + " source",
    kind: "manual",
    nodes: [
      {
        name: "Usage node",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password,
      },
    ],
  });
  assert.equal(response.status, 201);
  return sourceSchema.parse(await response.json());
}
async function usage(f: Fixture, id: string, cursor = "", who = "alice") {
  const response = await f.request(
    `/sources/${id}/usage${cursor ? "?cursor=" + cursor : ""}`,
    who,
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return sourceUsageResponseSchema.parse(await response.json());
}
async function sharing(f: Fixture, s: Source, value: Source["sharing"]) {
  const current = await (await f.request(`/sources/${s.id}`, "alice")).json();
  const response = await f.request(
    `/sources/${s.id}`,
    "alice",
    "PATCH",
    {
      name: current.name,
      record: current.record,
      status: current.status,
      sharing: value,
    },
    { "If-Match": `"${current.revision}"` },
  );
  assert.equal(response.status, 200, await response.clone().text());
}
async function subscription(f: Fixture, id: string, who = "bob") {
  const response = await f.request("/subscriptions", who, "POST", {
    name: "Private subscription name hidden",
    target: "clash-meta",
    inputs: [{ source_id: id, required: true, selector: { mode: "all" } }],
  });
  assert.equal(response.status, 201, await response.clone().text());
  return response.json();
}
async function actor(f: Fixture, who = "alice"): Promise<Principal> {
  return {
    id: f.ids[who],
    role: who === "owner" ? "owner" : "member",
    kind: "session",
    hash: await digest(f.cookies[who].split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
}
const circle = {
  visibility: "circle" as const,
  groups: [],
  excluded_member_ids: [] as string[],
};

test("usage distinguishes private, unbound and bound-without-distribution states and keeps private subscription names out", async (t) => {
  const f = await circleFixture(t, {
      origin: "http://127.0.0.1:18801",
      ipMode: "local",
    }),
    s = await source(f);
  let page = await usage(f, s.id);
  assert.equal(page.summary.visibility, "private");
  assert.equal(page.summary.total_members, 0);
  assert.equal(page.summary.node_count, 1);
  assert.equal(page.budget!.capacity, "unlimited");
  assert.equal(
    page.budget!.window_start,
    page.budget!.observed_at - page.budget!.window_seconds,
  );
  await sharing(f, s, circle);
  page = await usage(f, s.id);
  assert.equal(page.summary.visibility, "circle");
  assert.equal(page.summary.bound_members, 0);
  const sub = await subscription(f, s.id);
  page = await usage(f, s.id);
  assert.equal(page.summary.total_members, 1);
  assert.equal(page.summary.bound_members, 1);
  assert.equal(page.summary.distributed_members, 0);
  assert.equal(page.summary.bound_never_distributed_members, 1);
  assert.equal(page.summary.active_subscriptions, 1);
  assert.equal(page.items[0].authorization.kind, "circle");
  assert.equal(page.items[0].access_reason, "available");
  assert.equal(page.items[0].distribution_count, 0);
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, "bob")
  ).json();
  assert.equal(
    (await f.request(new URL(link.url).pathname.replace("/api/v1", ""), "none"))
      .status,
    200,
  );
  page = await usage(f, s.id);
  assert.equal(page.summary.distributed_members, 1);
  assert.equal(page.summary.bound_never_distributed_members, 0);
  assert.equal(page.items[0].distribution_count, 1);
  assert.equal(page.budget!.active_ip_count, 1);
  const count = page.items[0].distribution_count;
  assert.equal((await usage(f, s.id)).items[0].distribution_count, count);
  assert.ok(!JSON.stringify(page).includes("Private subscription name hidden"));
  assert.ok(!JSON.stringify(page).includes("synthetic-usage-details"));
  assert.ok(!JSON.stringify(page).includes("token_hash"));
  assert.equal(
    (await f.request(`/sources/${s.id}/usage`, "owner")).status,
    404,
  );
  // Missing safe metadata stays unknown instead of being reported as zero nodes.
  await f.db
    .prepare("UPDATE sources SET snapshot_id=?,revision=revision+1 WHERE id=?")
    .bind(crypto.randomUUID(), s.id)
    .run();
  const unknown = await usage(f, s.id);
  assert.equal(unknown.summary.node_count, null);
  assert.equal(unknown.budget!.capacity, "index_pending");
});

test("all current approved group paths are shown once; exclusions, pauses, archival and inactive members explain unavailability", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const groups = [];
  for (const name of ["Close friends", "Travel"]) {
    const g = await (
      await f.request("/groups", "owner", "POST", { name })
    ).json();
    assert.equal(
      (
        await f.request(
          `/groups/${g.id}/members`,
          "owner",
          "PUT",
          { member_ids: [f.ids.bob] },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    groups.push({ id: g.id, revision: 2, member_ids: [f.ids.bob] });
  }
  const selected = {
    visibility: "groups" as const,
    groups,
    excluded_member_ids: [] as string[],
  };
  await sharing(f, s, selected);
  await subscription(f, s.id);
  const row = async () => (await usage(f, s.id)).items[0];
  let current = await row();
  assert.equal(current.authorization.kind, "groups");
  if (current.authorization.kind !== "groups") throw Error("missing groups");
  assert.deepEqual(current.authorization.groups.map((g) => g.name).sort(), [
    "Close friends",
    "Travel",
  ]);
  assert.equal((await usage(f, s.id)).summary.bound_members, 1);
  await f.request(
    `/groups/${groups[0].id}/members`,
    "owner",
    "PUT",
    { member_ids: [] },
    { "If-Match": '"2"' },
  );
  current = await row();
  assert.equal(current.current_access, "available");
  assert.equal(current.authorization.kind, "groups");
  if (current.authorization.kind === "groups")
    assert.equal(current.authorization.groups.length, 1);
  await f.request(
    `/groups/${groups[1].id}/members`,
    "owner",
    "PUT",
    { member_ids: [] },
    { "If-Match": '"2"' },
  );
  current = await row();
  assert.equal(current.access_reason, "group_not_approved");
  assert.equal(current.authorization.kind, "none");
  await f.request(
    `/groups/${groups[1].id}/members`,
    "owner",
    "PUT",
    { member_ids: [f.ids.bob] },
    { "If-Match": '"3"' },
  );
  groups[1].revision = 4;
  await sharing(f, s, {
    ...selected,
    groups: [{ ...groups[1] }],
    excluded_member_ids: [f.ids.bob],
  });
  current = await row();
  assert.equal(current.access_reason, "excluded");
  assert.equal(current.is_excluded, true);
  assert.equal(current.authorization.kind, "none");
  await sharing(f, s, circle);
  await f.db
    .prepare(
      "UPDATE sources SET distribution_paused=1,revision=revision+1 WHERE id=?",
    )
    .bind(s.id)
    .run();
  current = await row();
  assert.equal(current.authorization.kind, "circle");
  assert.equal(current.access_reason, "distribution_paused");
  await f.db
    .prepare(
      "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
    )
    .bind(s.id)
    .run();
  assert.equal((await row()).access_reason, "source_archived");
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  current = await row();
  assert.equal(current.access_reason, "member_inactive");
  assert.equal(current.authorization.kind, "none");
});

test("window budgets deduplicate related sources across owners without exposing identities or foreign resource metadata", async (t) => {
  const f = await circleFixture(t),
    s = await source(f),
    sibling = await source(f),
    other = await source(f, "bob");
  const policy = await (
    await f.request(`/sources/${s.id}/distribution`, "alice")
  ).json();
  assert.equal(
    (
      await f.request(
        `/sources/${s.id}/distribution`,
        "alice",
        "PUT",
        { enabled: true, max_unique_ips: 1, window_seconds: 300 },
        { "If-Match": `"${policy.revision}"` },
      )
    ).status,
    200,
  );
  const bob = await actor(f, "bob"),
    alice = await actor(f);
  await new DistributionAdmission(f.env).reserve(
    bob,
    [{ id: other.id, revision: other.revision }],
    "198.51.100.7",
  );
  const page = await usage(f, s.id);
  assert.equal(page.budget!.capacity, "full");
  assert.equal(page.budget!.active_ip_count, 1);
  assert.equal(page.budget!.max_unique_ips, 1);
  assert.equal((await usage(f, sibling.id)).budget!.active_ip_count, 1);
  assert.equal(page.summary.distributed_members, 0); // Admission is not a member distribution record.
  assert.deepEqual(
    (
      await new DistributionAdmission(f.env).reserve(
        alice,
        [{ id: s.id, revision: s.revision }],
        "198.51.100.7",
      )
    ).accepted_ids,
    [s.id],
  );
  assert.deepEqual(
    (
      await new DistributionAdmission(f.env).reserve(
        alice,
        [{ id: s.id, revision: s.revision }],
        "198.51.100.8",
      )
    ).accepted_ids,
    [],
  );
  const key = await f.createKey("alice", ["sharing:usage:read"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  const viaKey = await usage(f, s.id, "", key.token);
  assert.equal(viaKey.budget!.active_ip_count, 1);
  for (const secret of [
    other.id,
    sibling.id,
    "bob source",
    "198.51.100.7",
    "198.51.100.8",
    "ip_key",
    "identity_key",
  ])
    assert.ok(!JSON.stringify(viaKey).includes(secret));
  await f.db
    .prepare("UPDATE source_ip_issues SET last_issued_at=?")
    .bind(page.observed_at - page.budget!.window_seconds)
    .run();
  assert.equal((await usage(f, s.id)).budget!.capacity, "available");
  await f.db
    .prepare("DELETE FROM source_limit_index WHERE source_id=?")
    .bind(other.id)
    .run();
  assert.equal((await usage(f, s.id)).budget!.capacity, "index_pending");
});

test("usage totals cover every member before pagination, while deleted bindings leave only recorded history", async (t) => {
  const f = await circleFixture(t),
    s = await source(f),
    now = Math.floor(Date.now() / 1000);
  const members: string[] = [];
  for (let i = 0; i < 53; i++) {
    const id = crypto.randomUUID(),
      sub = crypto.randomUUID();
    members.push(id);
    await f.db.batch([
      f.db
        .prepare(
          "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
        )
        .bind(id, id + "@example.invalid", "Member " + i, "2026-11-03"),
      f.db
        .prepare(
          "INSERT INTO subscriptions(id,owner_id,name,inputs,target,status,token_hash,sealed_token,created_at,updated_at) VALUES(?,?,?,?,?,'active',?,?,?,?)",
        )
        .bind(
          sub,
          id,
          "private-name-" + i,
          JSON.stringify([
            { source_id: s.id, required: false, selector: { mode: "all" } },
          ]),
          "clash-meta",
          sub,
          "synthetic",
          "2026-11-03",
          "2026-11-03",
        ),
      f.db
        .prepare("INSERT INTO source_usage_summaries VALUES(?,?,?,?,?)")
        .bind(s.id, id, now, now, 1),
    ]);
  }
  const first = await usage(f, s.id),
    second = await usage(f, s.id, first.next_cursor!);
  assert.equal(first.items.length, 50);
  assert.equal(second.items.length, 3);
  assert.equal(second.next_cursor, null);
  assert.equal(first.summary.total_members, 53);
  assert.equal(first.summary.bound_members, 53);
  assert.equal(first.summary.distributed_members, 53);
  assert.deepEqual(second.summary, first.summary);
  assert.equal(
    new Set([...first.items, ...second.items].map((m) => m.member_id)).size,
    53,
  );
  await f.db
    .prepare("DELETE FROM subscriptions WHERE owner_id=?")
    .bind(members[0])
    .run();
  const history = await usage(f, s.id);
  assert.equal(history.summary.total_members, 53);
  assert.equal(history.summary.bound_members, 52);
  assert.equal(history.summary.distributed_members, 53);
});

test("the final usage batch rejects scopes, ownership, policy or source revision changed after preparation", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const key = await f.createKey("alice", ["sharing:usage:read"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  const p: Principal = {
    ...(await actor(f)),
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    scopes: ["sharing:usage:read"],
    policy: {
      ...f.policy,
      sources: { existing_ids: [s.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: false },
      machines: { existing_ids: [], allow_create: false },
      recipes: { existing_ids: [], allow_create: false },
    },
  };
  const service = new SourceUsageService(f.env, p),
    read = (service.repo as SourceUsageReader).readUsagePage.bind(service.repo);
  (service.repo as SourceUsageReader).readUsagePage = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
      .bind(key.key.id)
      .run();
    return read(...args);
  };
  await assert.rejects(service.list(s.id), { code: "not_found" });
  const own = new SourceUsageService(f.env, await actor(f)),
    original = (own.repo as SourceUsageReader).readUsagePage.bind(own.repo);
  (own.repo as SourceUsageReader).readUsagePage = async (...args) => {
    await f.db
      .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
      .bind(s.id)
      .run();
    return original(...args);
  };
  await assert.rejects(own.list(s.id), { code: "not_found" });
  const changedPolicy = new SourceUsageService(f.env, await actor(f)),
    finalRead = (changedPolicy.repo as SourceUsageReader).readUsagePage.bind(
      changedPolicy.repo,
    );
  (changedPolicy.repo as SourceUsageReader).readUsagePage = async (...args) => {
    await f.db
      .prepare(
        "UPDATE source_limit_groups SET revision=revision+1 WHERE id IN (SELECT group_id FROM source_limit_bindings WHERE source_id=?)",
      )
      .bind(s.id)
      .run();
    return finalRead(...args);
  };
  await assert.rejects(changedPolicy.list(s.id), { code: "not_found" });
});
