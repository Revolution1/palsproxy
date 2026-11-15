import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  sourceSharingPreviewSchema,
  type SourceSharingProposal,
} from "@palsproxy/contracts";
import { SourceSharingService } from "../src/services/source-sharing.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
import { DistributionService } from "../src/services/distribution.ts";
import { SourceUsageService } from "../src/services/source-usage.ts";
import { openapi } from "../src/openapi.ts";
type Fixture = Awaited<ReturnType<typeof circleFixture>>;
const privateSharing = {
  visibility: "private" as const,
  groups: [],
  excluded_member_ids: [] as string[],
};
const circleSharing = { ...privateSharing, visibility: "circle" as const };
async function source(f: Fixture, password = "synthetic-sharing-secret") {
  const r = await f.request("/sources", "alice", "POST", {
    name: "Sharing task",
    kind: "manual",
    nodes: [
      {
        name: "Node",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        password,
        cipher: "aes-128-gcm",
      },
    ],
  });
  assert.equal(r.status, 201, await r.clone().text());
  return r.json();
}
async function preview(
  f: Fixture,
  id: string,
  input: SourceSharingProposal,
  who = "alice",
) {
  const r = await f.request(
    `/sources/${id}/sharing/preview`,
    who,
    "POST",
    input,
  );
  assert.equal(r.status, 200, await r.clone().text());
  return sourceSharingPreviewSchema.parse(await r.json());
}
async function save(
  f: Fixture,
  p: Awaited<ReturnType<typeof preview>>,
  who = "alice",
) {
  return f.request(
    `/sources/${p.source_id}/sharing`,
    who,
    "PUT",
    { ...p.proposal, preview_token: p.preview_token },
    { "If-Match": `"${p.revision}"` },
  );
}
test("sharing preview is read-only; atomic sharing and policy save preserves metadata and exposes no private information", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const group = await (
    await f.request(`/sources/${s.id}/distribution`, "alice")
  ).json();
  const input = {
    sharing: circleSharing,
    distribution: {
      revision: group.revision,
      policy: { enabled: true, max_unique_ips: 5, window_seconds: 21600 },
    },
  };
  const p = await preview(f, s.id, input);
  assert.equal(p.before_count, 0);
  assert.equal(p.after_count, 3);
  assert.equal(p.added_count, 3);
  assert.deepEqual(p.added.map((x) => x.display_name).sort(), [
    "admin",
    "bob",
    "owner",
  ]);
  const before = await (await f.request(`/sources/${s.id}`, "alice")).json();
  assert.equal(before.revision, 1);
  assert.equal(before.sharing.visibility, "private");
  assert.equal(p.policy_status!.effective_policy.max_unique_ips, 5);
  assert.ok(!JSON.stringify(p).includes("synthetic-sharing-secret"));
  assert.ok(!JSON.stringify(p).includes("@example.invalid"));
  assert.equal((await save(f, p)).status, 200);
  const after = await (await f.request(`/sources/${s.id}`, "alice")).json();
  assert.equal(after.name, s.name);
  assert.deepEqual(after.record, s.record);
  assert.equal(after.status, "active");
  assert.equal(after.sharing.visibility, "circle");
  assert.equal(after.revision, 2);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 200);
  const shrink = await preview(f, s.id, {
    sharing: { ...circleSharing, excluded_member_ids: [f.ids.bob] },
    distribution: null,
  });
  assert.equal(shrink.removed_count, 1);
  assert.equal(shrink.removed[0].id, f.ids.bob);
  assert.equal((await save(f, shrink)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 404);
  assert.equal(
    (await f.request(`/sources/${s.id}/sharing/preview`, "bob", "POST", input))
      .status,
    404,
  );
  assert.equal((await save(f, p)).status, 409);
});
test("membership or policy changes invalidate previews and source+policy changes roll back together", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const group = await (
    await f.request(`/sources/${s.id}/distribution`, "alice")
  ).json();
  const input = {
    sharing: circleSharing,
    distribution: {
      revision: group.revision,
      policy: { enabled: true, max_unique_ips: 2, window_seconds: 21600 },
    },
  };
  const p = await preview(f, s.id, input);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  assert.equal((await save(f, p)).status, 409);
  assert.equal(
    (await (await f.request(`/sources/${s.id}`, "alice")).json()).revision,
    1,
  );
  assert.equal(
    (await (await f.request(`/sources/${s.id}/distribution`, "alice")).json())
      .enabled,
    false,
  );
  const fresh = await preview(f, s.id, input);
  const actor: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new SourceSharingService(f.env, actor);
  const original = service.repo.save.bind(service.repo);
  service.repo.save = async (...args) => {
    await f.db
      .prepare(
        "UPDATE members SET display_name='Changed while confirming' WHERE id=?",
      )
      .bind(f.ids.owner)
      .run();
    return original(...args);
  };
  await assert.rejects(
    service.save(s.id, 1, {
      ...fresh.proposal,
      preview_token: fresh.preview_token,
    }),
    (e: unknown) => (e as { code: string }).code === "revision_conflict",
  );
  assert.equal(
    (await (await f.request(`/sources/${s.id}`, "alice")).json()).sharing
      .visibility,
    "private",
  );
  assert.equal(
    (await (await f.request(`/sources/${s.id}/distribution`, "alice")).json())
      .revision,
    1,
  );
  await f.db
    .prepare("UPDATE source_limit_groups SET revision=revision+1 WHERE id=?")
    .bind(group.id)
    .run();
  assert.equal((await save(f, fresh)).status, 409);
});
test("stale group approvals do not approve newcomers; removal narrows immediately and explicit exclusions override rejoin", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const created = await f.request("/groups", "owner", "POST", {
    name: "Friends",
  });
  const g = await created.json();
  const members = async (revision: number, ids: string[]) => {
    const r = await f.request(
      `/groups/${g.id}/members`,
      "owner",
      "PUT",
      { member_ids: ids },
      { "If-Match": `"${revision}"` },
    );
    assert.equal(r.status, 200, await r.clone().text());
  };
  await members(1, [f.ids.bob]);
  const initial = {
    visibility: "groups" as const,
    excluded_member_ids: [],
    groups: [{ id: g.id, revision: 2, member_ids: [f.ids.bob] }],
  };
  assert.equal(
    (
      await save(
        f,
        await preview(f, s.id, { sharing: initial, distribution: null }),
      )
    ).status,
    200,
  );
  await members(2, [f.ids.bob, f.ids.admin]);
  const noExpansion = await preview(f, s.id, {
    sharing: initial,
    distribution: null,
  });
  assert.equal(noExpansion.after_count, 1);
  assert.equal(noExpansion.sharing_adjusted, true);
  assert.equal((await save(f, noExpansion)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "admin")).status, 404);
  await members(3, [f.ids.admin]);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 404);
  await members(4, [f.ids.bob, f.ids.admin]);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 200);
  const rejoin = await preview(f, s.id, {
    sharing: noExpansion.proposal.sharing,
    distribution: null,
  });
  assert.equal(rejoin.after_count, 1);
  assert.deepEqual(rejoin.proposal.sharing.groups[0].member_ids, [f.ids.bob]);
  assert.equal((await save(f, rejoin)).status, 200);
  const excluded = await preview(f, s.id, {
    sharing: { ...rejoin.proposal.sharing, excluded_member_ids: [f.ids.bob] },
    distribution: null,
  });
  assert.equal(excluded.removed_count, 1);
  assert.equal((await save(f, excluded)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 404);
  const approved = await preview(f, s.id, {
    sharing: {
      ...initial,
      groups: [{ id: g.id, revision: 5, member_ids: [f.ids.bob, f.ids.admin] }],
    },
    distribution: null,
  });
  assert.equal(approved.added_count, 2);
  assert.equal((await save(f, approved)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 200);
});
test("keys must cover every policy-bound source and recheck fresh scopes in the final transaction", async (t) => {
  const f = await circleFixture(t),
    s = await source(f),
    sibling = await source(f);
  const k = await f.createKey("alice", ["sources:share", "sources:policy"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  const group = await (
    await f.request(`/sources/${s.id}/distribution`, "alice")
  ).json();
  const input = {
    sharing: circleSharing,
    distribution: {
      revision: group.revision,
      policy: { enabled: true, max_unique_ips: 4, window_seconds: 21600 },
    },
  };
  assert.equal(
    (
      await f.request(
        `/sources/${s.id}/sharing/preview`,
        k.token,
        "POST",
        input,
      )
    ).status,
    403,
  );
  const p = await preview(
    f,
    s.id,
    { sharing: circleSharing, distribution: null },
    k.token,
  );
  const principal: Principal = {
    kind: "key",
    id: f.ids.alice,
    role: "member",
    hash: await digest(k.token),
    key_id: k.key.id,
    scopes: ["sources:share", "sources:policy"],
    created_at: 0,
    policy: {
      ...f.policy,
      sources: { existing_ids: [s.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: false },
      machines: { existing_ids: [], allow_create: false },
      recipes: { existing_ids: [], allow_create: false },
    },
  };
  const service = new SourceSharingService(f.env, principal),
    original = service.repo.save.bind(service.repo);
  service.repo.save = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
      .bind(k.key.id)
      .run();
    return original(...args);
  };
  await assert.rejects(
    service.save(s.id, 1, { ...p.proposal, preview_token: p.preview_token }),
  );
  assert.equal(
    (await (await f.request(`/sources/${s.id}`, "alice")).json()).revision,
    1,
  );
  assert.ok(sibling.id !== s.id);
});
test("sharing previews retain empty approved groups and never substitute an unapproved current member", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const g = await (
    await f.request("/groups", "owner", "POST", { name: "Empty approval" })
  ).json();
  await f.request(
    `/groups/${g.id}/members`,
    "owner",
    "PUT",
    { member_ids: [f.ids.bob] },
    { "If-Match": '"1"' },
  );
  const input = {
    sharing: {
      visibility: "groups" as const,
      groups: [{ id: g.id, revision: 2, member_ids: [f.ids.bob] }],
      excluded_member_ids: [],
    },
    distribution: null,
  };
  assert.equal((await save(f, await preview(f, s.id, input))).status, 200);
  // A member status change can narrow the audience without changing group.revision.
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  const suspended = await preview(f, s.id, input);
  assert.equal(suspended.after_count, 0);
  assert.equal(suspended.sharing_adjusted, true);
  assert.deepEqual(suspended.proposal.sharing.groups[0].member_ids, []);
  await f.db
    .prepare("UPDATE members SET status='active' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  await f.request(
    `/groups/${g.id}/members`,
    "owner",
    "PUT",
    { member_ids: [f.ids.admin] },
    { "If-Match": '"2"' },
  );
  const p = await preview(f, s.id, input);
  assert.equal(p.after_count, 0);
  assert.deepEqual(p.proposal.sharing.groups[0].member_ids, []);
  assert.equal((await save(f, p)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "admin")).status, 404);
});
test("policy writes and usage reads reject cached key principals after current scope or resource removal", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const k = await f.createKey(
    "alice",
    ["sources:read", "sources:policy", "sharing:usage:read"],
    { ...f.policy, sources: { existing_ids: [s.id], allow_create: false } },
  );
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    key_id: k.key.id,
    hash: await digest(k.token),
    created_at: 0,
    scopes: ["sources:read", "sources:policy", "sharing:usage:read"],
    policy: {
      ...f.policy,
      sources: { existing_ids: [s.id], allow_create: false },
      subscriptions: { existing_ids: [], allow_create: false },
      machines: { existing_ids: [], allow_create: false },
      recipes: { existing_ids: [], allow_create: false },
    },
  };
  const policy = new DistributionService(f.env, p),
    original = policy.repo.set.bind(policy.repo);
  policy.repo.set = async (...args) => {
    await f.db
      .prepare(
        'UPDATE api_keys SET scopes=\'["sources:read","sharing:usage:read"]\' WHERE id=?',
      )
      .bind(k.key.id)
      .run();
    return original(...args);
  };
  await assert.rejects(
    policy.set(s.id, 1, {
      enabled: true,
      max_unique_ips: 2,
      window_seconds: 300,
    }),
  );
  assert.equal(
    (await (await f.request(`/sources/${s.id}/distribution`, "alice")).json())
      .enabled,
    false,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.sources.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(k.key.id)
    .run();
  await assert.rejects(new SourceUsageService(f.env, p).list(s.id), {
    code: "not_found",
  });
});
test("discovered sharing operations let a minimally scoped key preview and commit the same atomic settings", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const key = await f.createKey("alice", ["sources:share", "sources:policy"], {
    ...f.policy,
    sources: { existing_ids: [s.id], allow_create: false },
  });
  const caps = await (await f.request("/capabilities", "none")).json();
  for (const id of ["previewSourceSharing", "saveSourceSharing"])
    assert.ok(caps.operations.some((op: { id: string }) => op.id === id));
  const path = openapi.paths["/api/v1/sources/{id}/sharing"] as {
    put: { parameters: { name: string }[]; "x-required-scope": string };
  };
  assert.ok(path.put.parameters.some((p) => p.name === "If-Match"));
  assert.equal(path.put["x-required-scope"], "sources:share");
  const policy = await (
    await f.request(`/sources/${s.id}/distribution`, "alice")
  ).json();
  const p = await preview(
    f,
    s.id,
    {
      sharing: circleSharing,
      distribution: {
        revision: policy.revision,
        policy: { enabled: true, max_unique_ips: 5, window_seconds: 21600 },
      },
    },
    key.token,
  );
  assert.equal((await save(f, p, key.token)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "bob")).status, 200);
  assert.equal(
    (await (await f.request(`/sources/${s.id}/distribution`, "alice")).json())
      .enabled,
    true,
  );
  assert.equal((await f.request(`/sources/${s.id}`, key.token)).status, 403);
});
