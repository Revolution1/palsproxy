import { groupCatalogStore } from "../src/repositories/group-catalog.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { manyGroupShares } from "./fixtures/group-impact-many.ts";
import { sourceSharingSchema } from "@palsproxy/contracts";

test("group deletion revokes only this group, preserves resources, and rejects stale confirmation", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { group, sources } = await manyGroupShares(f, 2);
  const path = "/groups/" + group.id;
  const headers = { "If-Match": '"2"' };
  const preview = async (who = "owner") =>
    f.request(path + "/preview", who, "POST", { action: "delete" }, headers);
  assert.equal((await preview("bob")).status, 403);
  const key = await f.createKey("owner", ["groups:manage"], {
    ...f.policy,
    groups: { existing_ids: [group.id], allow_create: false },
  });
  assert.equal((await preview(key.token)).status, 403);
  const first = await (await preview()).json();
  assert.equal(first.sources.length, 2);
  assert.equal(first.sources[0].lost_count, 1);
  assert.equal(first.removed.length, 2);
  assert.equal(
    (await f.request(path, "owner", "DELETE", { action: "delete" }, headers))
      .status,
    400,
  );
  // A new approval through another group changes the preview and must invalidate confirmation.
  const other = await (
    await f.request("/groups", "owner", "POST", { name: "Other friends" })
  ).json();
  await f.request(
    `/groups/${other.id}/members`,
    "owner",
    "PUT",
    { member_ids: [f.ids.bob] },
    { "If-Match": '"1"' },
  );
  const row = await f.db
    .prepare("SELECT sharing FROM sources WHERE id=?")
    .bind(sources[1].id)
    .first<{ sharing: string }>();
  const sharing = JSON.parse(row!.sharing);
  sharing.groups.push({ id: other.id, revision: 2, member_ids: [f.ids.bob] });
  await f.db
    .prepare("UPDATE sources SET sharing=?,revision=revision+1 WHERE id=?")
    .bind(JSON.stringify(sharing), sources[1].id)
    .run();
  await f.db
    .prepare(
      "INSERT INTO source_group_grants(source_id,group_id,member_id) VALUES(?,?,?)",
    )
    .bind(sources[1].id, other.id, f.ids.bob)
    .run();
  assert.equal(
    (
      await f.request(
        path,
        "owner",
        "DELETE",
        { action: "delete", preview_token: first.preview_token },
        headers,
      )
    ).status,
    409,
  );
  assert.ok(
    await f.db
      .prepare("SELECT id FROM member_groups WHERE id=?")
      .bind(group.id)
      .first(),
  );
  const fresh = await (await preview()).json();
  assert.equal(
    fresh.sources.find((s: any) => s.id === sources[1].id).retained_count,
    1,
  );
  const input = { action: "delete", preview_token: fresh.preview_token };
  const deleted = await f.request(path, "owner", "DELETE", input, headers);
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal(
    (await f.request(path, "owner", "DELETE", input, headers)).status,
    200,
  );
  assert.equal((await preview()).status, 404);
  assert.equal((await f.request("/groups", "owner")).status, 200);
  assert.equal(
    await f.db
      .prepare("SELECT id FROM member_groups WHERE id=?")
      .bind(group.id)
      .first(),
    null,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM members")
      .first<{ n: number }>())!.n,
    4,
  );
  for (const source of sources) {
    const saved = await f.db
      .prepare("SELECT sharing,visibility FROM sources WHERE id=?")
      .bind(source.id)
      .first<{ sharing: string; visibility: string }>();
    assert.ok(saved);
    sourceSharingSchema.parse(JSON.parse(saved.sharing));
    assert.equal(
      saved.visibility,
      source.id === sources[0].id ? "private" : "groups",
    );
  }
  assert.equal(
    (await f.request("/sources/" + sources[0].id, "bob")).status,
    404,
  );
  assert.equal(
    (await f.request("/sources/" + sources[1].id, "bob")).status,
    200,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_group_grants WHERE group_id=?")
      .bind(group.id)
      .first<{ n: number }>())!.n,
    0,
  );
  assert.equal(
    (await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE action='group.deleted' AND resource_id=?",
      )
      .bind(group.id)
      .first<{ n: number }>())!.n,
    1,
  );
});

test("scoped keys can delete archived groups and final transaction guards prevent stale deletion", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const { group, sources } = await manyGroupShares(f, 1);
  const { GroupChangeService } =
    await import("../src/services/group-change.ts");
  const { CircleRepository } = await import("../src/repositories/circle.ts");
  const { digest } = await import("../src/services/setup.ts");
  const actor = {
    id: f.ids.owner,
    role: "owner" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.owner.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new GroupChangeService(f.env, actor);
  const proposal = { action: "delete" as const };
  const preview = await service.preview(group.id, 2, proposal);
  const guards = await service.guard(group.id, 2, {
    ...proposal,
    preview_token: preview.preview_token,
  });
  await f.db
    .prepare("UPDATE sources SET name='Changed after confirmation' WHERE id=?")
    .bind(sources[0].id)
    .run();
  await assert.rejects(
    groupCatalogStore(f.env,actor).removeGroup(actor, group.id, 2, guards),
    (error: any) => error.code === "revision_conflict",
  );
  assert.equal(
    (await f.request("/sources/" + sources[0].id, "bob")).status,
    200,
  );
  await f.request(
    "/groups/" + group.id,
    "owner",
    "PATCH",
    { name: group.name, status: "archived" },
    { "If-Match": '"2"' },
  );
  const key = await f.createKey("owner", ["groups:manage", "members:read"], {
    ...f.policy,
    groups: { existing_ids: [group.id], allow_create: false },
  });
  const headers = { "If-Match": '"3"' };
  const restricted = await (
    await f.request(
      `/groups/${group.id}/preview`,
      key.token,
      "POST",
      proposal,
      headers,
    )
  ).json();
  assert.equal(restricted.sources_scope, "unavailable");
  assert.equal(restricted.sources.length, 0);
  const input = { ...proposal, preview_token: restricted.preview_token };
  assert.equal(
    (
      await f.request(
        "/groups/" + group.id,
        key.token,
        "DELETE",
        input,
        headers,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        "/groups/" + group.id,
        key.token,
        "DELETE",
        input,
        headers,
      )
    ).status,
    200,
  );
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=? WHERE id=?")
    .bind(Math.floor(Date.now() / 1000), key.key.id)
    .run();
  assert.equal(
    (
      await f.request(
        "/groups/" + group.id,
        key.token,
        "DELETE",
        input,
        headers,
      )
    ).status,
    401,
  );
  const source = await (
    await f.request("/sources/" + sources[0].id, "owner")
  ).json();
  assert.equal(source.sharing.visibility, "private");
});

test("deleting a group invalidates existing subscription output and conditional downloads", async (t) => {
  const f = await circleFixture(t, {
    runtime: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const { group, sources } = await manyGroupShares(f, 1);
  const response = await f.request("/subscriptions", "bob", "POST", {
    name: "Group subscription",
    target: "clash-meta",
    inputs: [
      { source_id: sources[0].id, required: true, selector: { mode: "all" } },
    ],
  });
  assert.equal(response.status, 201);
  const sub = await response.json();
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, "bob")
  ).json();
  const path = new URL(link.url).pathname.replace("/api/v1", "");
  const before = await f.request(path, "none");
  assert.equal(before.status, 200);
  assert.ok((await before.text()).includes("synthetic-pagination-0"));
  const headers = { "If-Match": '"2"' };
  const archive = await (
    await f.request(
      `/groups/${group.id}/preview`,
      "owner",
      "POST",
      { name: group.name, status: "archived" },
      headers,
    )
  ).json();
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}`,
        "owner",
        "DELETE",
        { action: "delete", preview_token: archive.preview_token },
        headers,
      )
    ).status,
    409,
  );
  const preview = await (
    await f.request(
      `/groups/${group.id}/preview`,
      "owner",
      "POST",
      { action: "delete" },
      headers,
    )
  ).json();
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}`,
        "owner",
        "DELETE",
        { action: "delete", preview_token: preview.preview_token },
        headers,
      )
    ).status,
    200,
  );
  const after = await f.request(path, "none", "GET", undefined, {
    "If-None-Match": before.headers.get("ETag") ?? '"old"',
  });
  assert.equal(after.status, 409);
  assert.equal(
    after.headers.get("Cache-Control"),
    "private, no-store, max-age=0",
  );
  assert.ok(!(await after.text()).includes("synthetic-pagination-0"));
});
