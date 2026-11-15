import { groupCatalogStore } from "../src/repositories/group-catalog.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { groupChangePreviewSchema } from "@palsproxy/contracts";
import { GroupChangeService } from "../src/services/group-change.ts";
import { CircleRepository } from "../src/repositories/circle.ts";
import { digest } from "../src/services/setup.ts";

test("group previews compare live grant unions, exclusions and retained approvals without leaking hidden sources", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const makeGroup = async (name: string, members: string[]) => {
    const group = await (
      await f.request("/groups", "owner", "POST", { name })
    ).json();
    assert.equal(
      (
        await f.request(
          `/groups/${group.id}/members`,
          "owner",
          "PUT",
          { member_ids: members },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    return { ...group, revision: 2, member_ids: members };
  };
  const a = await makeGroup("Main", [f.ids.owner, f.ids.alice, f.ids.bob]);
  const b = await makeGroup("Backup", [f.ids.bob]);
  const makeSource = async (
    name: string,
    who: string,
    groups: any[],
    excluded: string[] = [],
  ) => {
    const result = await f.request("/sources", who, "POST", {
      name,
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          password: "synthetic-secret",
          cipher: "aes-128-gcm",
        },
      ],
    });
    assert.equal(result.status, 201, await result.clone().text());
    const source = await result.json();
    const proposal = {
      sharing: {
        visibility: "groups",
        groups: groups.map((g) => ({
          id: g.id,
          revision: g.revision,
          member_ids: g.member_ids,
        })),
        excluded_member_ids: excluded,
      },
      distribution: null,
    };
    const previewResponse = await f.request(
      `/sources/${source.id}/sharing/preview`,
      who,
      "POST",
      proposal,
    );
    assert.equal(
      previewResponse.status,
      200,
      await previewResponse.clone().text(),
    );
    const preview = await previewResponse.json();
    assert.equal(
      (
        await f.request(
          `/sources/${source.id}/sharing`,
          who,
          "PUT",
          { ...preview.proposal, preview_token: preview.preview_token },
          { "If-Match": `"${preview.revision}"` },
        )
      ).status,
      200,
    );
    return source;
  };
  const single = await makeSource("Single group", "owner", [a]);
  const union = await makeSource("Two groups", "owner", [a, b]);
  const excluded = await makeSource("Excluded", "owner", [a], [f.ids.bob]);
  const hidden = await makeSource("Hidden contributor source", "alice", [
    { ...a, member_ids: [f.ids.bob] },
  ]);
  const proposal = {
    name: a.name,
    status: "active",
    member_ids: [f.ids.owner, f.ids.alice, f.ids.admin],
  };
  const preview = async (
    input = proposal,
    revision = 2,
    who = "owner",
    token?: string,
  ) =>
    f.request(`/groups/${a.id}/preview`, who, "POST", input, {
      "If-Match": `"${revision}"`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });
  assert.equal((await preview(proposal, 2, "alice")).status, 403);
  const response = await preview();
  assert.equal(response.status, 200, await response.clone().text());
  const impact = groupChangePreviewSchema.parse(await response.json());
  assert.deepEqual(
    impact.added.map((m) => m.id),
    [f.ids.admin],
  );
  assert.deepEqual(
    impact.removed.map((m) => m.id),
    [f.ids.bob],
  );
  assert.equal(impact.total_sources, 3);
  assert.equal(impact.sources.find((s) => s.id === single.id)?.lost_count, 1);
  assert.equal(impact.sources.find((s) => s.id === union.id)?.lost_count, 0);
  assert.equal(
    impact.sources.find((s) => s.id === union.id)?.retained_count,
    2,
  );
  assert.equal(impact.sources.find((s) => s.id === excluded.id)?.lost_count, 0);
  assert.equal(
    impact.sources.find((s) => s.id === single.id)?.pending_count,
    1,
  );
  assert.equal(JSON.stringify(impact).includes(hidden.id), false);
  assert.equal(JSON.stringify(impact).includes("synthetic-secret"), false);
  assert.equal(JSON.stringify(impact).includes("@"), false);
  const policy = {
    ...f.policy,
    groups: { existing_ids: [a.id], allow_create: false },
    sources: { existing_ids: [single.id], allow_create: false },
  };
  const minimal = await f.createKey("owner", ["groups:manage"], policy);
  assert.equal((await preview(proposal, 2, "", minimal.token)).status, 403);
  const noSources = await f.createKey(
    "owner",
    ["groups:manage", "members:read"],
    policy,
  );
  const limited = await (
    await preview(proposal, 2, "", noSources.token)
  ).json();
  assert.equal(limited.sources_scope, "unavailable");
  assert.deepEqual(limited.sources, []);
  const scoped = await f.createKey(
    "owner",
    ["groups:manage", "members:read", "sources:read"],
    policy,
  );
  const allowed = await (await preview(proposal, 2, "", scoped.token)).json();
  assert.deepEqual(
    allowed.sources.map((s: any) => s.id),
    [single.id],
  );
  const save = (input: unknown, revision: number) =>
    f.request(`/groups/${a.id}`, "owner", "PATCH", input, {
      "If-Match": `"${revision}"`,
    });
  assert.equal(
    (await save({ ...proposal, preview_token: impact.preview_token }, 2))
      .status,
    200,
  );
  assert.equal((await f.request(`/sources/${single.id}`, "bob")).status, 404);
  assert.equal((await f.request(`/sources/${union.id}`, "bob")).status, 200);
  assert.equal((await f.request(`/sources/${single.id}`, "admin")).status, 404);
  const rejoin = {
    ...proposal,
    member_ids: [f.ids.owner, f.ids.alice, f.ids.bob],
  };
  const restored = await (await preview(rejoin, 3)).json();
  assert.equal(
    restored.sources.find((s: any) => s.id === single.id).gained_count,
    1,
  );
  assert.equal(
    restored.sources.find((s: any) => s.id === excluded.id).gained_count,
    0,
  );
  // Changing the proposal or grant graph invalidates the confirmation without applying the rename.
  assert.equal(
    (
      await save(
        { ...rejoin, name: "Tampered", preview_token: restored.preview_token },
        3,
      )
    ).status,
    409,
  );
  await f.db
    .prepare(
      "DELETE FROM source_group_grants WHERE source_id=? AND member_id=?",
    )
    .bind(single.id, f.ids.bob)
    .run();
  assert.equal(
    (await save({ ...rejoin, preview_token: restored.preview_token }, 3))
      .status,
    409,
  );
  const current = (
    await (await f.request("/groups", "owner")).json()
  ).items.find((g: any) => g.id === a.id);
  assert.equal(current.name, a.name);
  assert.equal(current.revision, 3);
  const archive = { name: a.name, status: "archived", member_ids: undefined };
  const archiveImpact = await (await preview(archive as any, 3)).json();
  assert.equal(
    archiveImpact.sources.find((s: any) => s.id === union.id).lost_count,
    1,
  );
  assert.equal(
    (await save({ ...archive, preview_token: archiveImpact.preview_token }, 3))
      .status,
    200,
  );
});

test("final group transaction rejects state changes after preview validation", async (t) => {
  const f = await circleFixture(t);
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Before" })
  ).json();
  const p = {
    id: f.ids.owner,
    role: "owner" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.owner.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const service = new GroupChangeService(f.env, p);
  const proposal = {
    name: "After",
    status: "active" as const,
    member_ids: [f.ids.bob],
  };
  const preview = await service.preview(group.id, 1, proposal);
  const guards = await service.guard(group.id, 1, {
    ...proposal,
    preview_token: preview.preview_token,
  });
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  await assert.rejects(
    groupCatalogStore(f.env,p).changeGroup(
      p,
      group.id,
      1,
      proposal,
      guards,
    ),
    (e: unknown) => (e as { code: string }).code === "revision_conflict",
  );
  const row = await f.db
    .prepare("SELECT name,revision FROM member_groups WHERE id=?")
    .bind(group.id)
    .first();
  assert.deepEqual(row, { name: "Before", revision: 1 });
});
