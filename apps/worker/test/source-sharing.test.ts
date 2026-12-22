import test from "node:test";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";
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
test("an empty shared group follows its live roster, exclusions override rejoin, and private scope revokes access", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const created = await f.request("/groups", "alice", "POST", {
    name: "Friends",
  });
  const g = await created.json();
  const members = async (revision: number, ids: string[]) => {
    const r = await f.request(
      `/groups/${g.id}/members`,
      "alice",
      "PUT",
      { member_ids: ids },
      { "If-Match": `"${revision}"` },
    );
    assert.equal(r.status, 200, await r.clone().text());
  };
  const sharing = {
    visibility: "groups" as const,
    excluded_member_ids: [] as string[],
    groups: [{ id: g.id }],
  };
  const write = async (value: SourceSharingProposal["sharing"], revision: number) => {
    const response = await f.request(
      `/sources/${s.id}/sharing`,
      "alice",
      "PUT",
      { sharing: value, distribution: null },
      { "If-Match": `"${revision}"` },
    );
    assert.equal(response.status, 200, await response.clone().text());
  };
  const visible = async (who: "bob" | "admin") =>
    (await f.request(`/sources/${s.id}`, who)).status;
  await write(sharing, 1);
  assert.equal(await visible("bob"), 404);
  await members(1, [f.ids.bob, f.ids.admin]);
  assert.equal(await visible("bob"), 200);
  assert.equal(await visible("admin"), 200);
  await members(2, [f.ids.admin]);
  assert.equal(await visible("bob"), 404);
  await write({ ...sharing, excluded_member_ids: [f.ids.bob] }, 2);
  await members(3, [f.ids.bob, f.ids.admin]);
  assert.equal(await visible("bob"), 404);
  assert.equal(await visible("admin"), 200);
  await write(privateSharing, 3);
  assert.equal(await visible("admin"), 404);
});
test("member keys can change owned policy-bound sources and recheck credentials in the final transaction", async (t) => {
  const f = await circleFixture(t),
    s = await source(f),
    sibling = await source(f);
  const k = await f.createKey("alice");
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
    200,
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

    created_at: 0,

  };
  const service = new SourceSharingService(f.env, principal),
    original = service.repo.save.bind(service.repo);
  service.repo.save = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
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
test("sharing previews account for member status and the current group roster", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const g = await (
    await f.request("/groups", "alice", "POST", { name: "Empty approval" })
  ).json();
  await f.request(
    `/groups/${g.id}/members`,
    "alice",
    "PUT",
    { member_ids: [f.ids.bob] },
    { "If-Match": '"1"' },
  );
  const input = {
    sharing: {
      visibility: "groups" as const,
      groups: [{ id: g.id }],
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
  assert.deepEqual(suspended.proposal.sharing.groups, [{ id: g.id }]);
  await f.db
    .prepare("UPDATE members SET status='active' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  await f.request(
    `/groups/${g.id}/members`,
    "alice",
    "PUT",
    { member_ids: [f.ids.admin] },
    { "If-Match": '"2"' },
  );
  const p = await preview(f, s.id, input);
  assert.equal(p.after_count, 1);
  assert.deepEqual(p.proposal.sharing.groups, [{ id: g.id }]);
  assert.equal((await save(f, p)).status, 200);
  assert.equal((await f.request(`/sources/${s.id}`, "admin")).status, 200);
});
test("0141 preserves source and group revisions, exclusions and the live audience when removing historical grants", async (t) => {
  // Exercise the current authenticated group write against the pre-0141
  // sharing data. Sessions and per-subscription withdrawal are independent.
  const f = await circleFixture(t, {
    migrationsThrough: "0140_member_key_permissions.sql",
    extraMigrations: ["0145_account_sessions.sql", "0147_subscription_access.sql", "0151_refresh_route.sql"],
  });
  const s = await source(f);
  const group = await (await f.request("/groups", "alice", "POST", { name: "Current members" })).json();
  const updated = await f.request("/groups/" + group.id + "/members", "alice", "PUT", { member_ids: [f.ids.bob, f.ids.admin] }, { "If-Match": '"1"' });
  assert.equal(updated.status, 200);
  const legacy = {
    visibility: "groups",
    groups: [{ id: group.id, revision: 1, member_ids: [f.ids.admin] }],
    excluded_member_ids: [f.ids.admin],
  };
  await f.db.prepare("UPDATE sources SET sharing=?,visibility='groups',revision=7 WHERE id=?")
    .bind(JSON.stringify(legacy), s.id).run();
  await f.db.prepare("INSERT INTO source_group_grants VALUES(?,?,?)").bind(s.id, group.id, f.ids.admin).run();
  const sql = await readFile(new URL("../../../packages/database/migrations/0141_dynamic_sharing_groups.sql", import.meta.url), "utf8");
  await f.db.batch(migrationStatements(sql).map(statement => f.db.prepare(statement)));
  const current = await (await f.request("/sources/" + s.id, "alice")).json();
  assert.equal(current.revision, 7);
  assert.deepEqual(current.sharing, { ...legacy, groups: [{ id: group.id }] });
  assert.equal(await f.db.prepare("SELECT revision FROM member_groups WHERE id=?").bind(group.id).first("revision"), 2);
  assert.equal((await f.request("/sources/" + s.id, "bob")).status, 200);
  assert.equal((await f.request("/sources/" + s.id, "admin")).status, 404);
  assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='source_group_grants'").first(), null);
});
test("policy writes and usage reads reject cached principals after key revocation", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const k = await f.createKey(
    "alice",
  );
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    key_id: k.key.id,
    hash: await digest(k.token),
    created_at: 0,


  };
  const policy = new DistributionService(f.env, p),
    original = policy.repo.set.bind(policy.repo);
  policy.repo.set = async (...args) => {
    await f.db
      .prepare(
        "UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?",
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
      "UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?",
    )
    .bind(k.key.id)
    .run();
  await assert.rejects(new SourceUsageService(f.env, p).list(s.id), {
    code: "not_found",
  });
});
test("discovered sharing operations let a member key preview and commit the same atomic settings", async (t) => {
  const f = await circleFixture(t),
    s = await source(f);
  const key = await f.createKey("alice");
  const caps = await (await f.request("/capabilities", "none")).json();
  for (const id of ["previewSourceSharing", "saveSourceSharing"])
    assert.ok(caps.operations.some((op: { id: string }) => op.id === id));
  const path = openapi.paths["/api/v1/sources/{id}/sharing"] as {
    put: { parameters: { name: string }[]; "x-required-scope": string };
  };
  assert.ok(path.put.parameters.some((p) => p.name === "If-Match"));
  assert.equal(path.put["x-required-scope"], undefined);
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
  assert.equal((await f.request(`/sources/${s.id}`, key.token)).status, 200);
});
