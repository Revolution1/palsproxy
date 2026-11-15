import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("member share counts match visible shared sources including self, exclusions, groups and key limits", async (t) => {
  const f = await circleFixture(t);
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Travel" })
  ).json();
  await f.request(
    `/groups/${group.id}/members`,
    "owner",
    "PUT",
    { member_ids: [f.ids.alice] },
    { "If-Match": '"1"' },
  );
  const sources = [];
  for (const sharing of [
    { visibility: "circle", groups: [], excluded_member_ids: [] },
    { visibility: "private", groups: [], excluded_member_ids: [] },
    { visibility: "circle", groups: [], excluded_member_ids: [f.ids.alice] },
    {
      visibility: "groups",
      groups: [{ id: group.id, revision: 2, member_ids: [f.ids.alice] }],
      excluded_member_ids: [],
    },
  ]) {
    const response = await f.request("/sources", "bob", "POST", {
      name: "Source " + sources.length,
      kind: "manual",
      sharing,
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    });
    assert.equal(response.status, 201);
    sources.push(await response.json());
  }
  const counts = async (who: string, token?: string) => {
    const headers: Record<string, string> = token
      ? { Authorization: "Bearer " + token }
      : {};
    const response = await f.request(
      "/members?q=bob",
      who,
      "GET",
      undefined,
      headers,
    );
    assert.equal(response.status, 200);
    const member = (await response.json()).items[0];
    const list = await f.request(
      `/sources?owner_id=${f.ids.bob}&view=visible_shared`,
      who,
      "GET",
      undefined,
      headers,
    );
    return { member, list };
  };
  for (const [who, expected] of [
    ["alice", 2],
    ["bob", 3],
    ["owner", 2],
  ] as const) {
    const { member, list } = await counts(who);
    assert.equal(member.visible_share_count, expected);
    assert.equal((await list.json()).items.length, expected);
  }
  const directoryOnly = await f.createKey("alice", ["members:read"]);
  const missing = await counts("", directoryOnly.token);
  assert.equal(missing.member.visible_share_count, null);
  assert.equal(missing.list.status, 403);
  const scoped = await f.createKey("alice", ["members:read", "sources:read"], {
    ...f.policy,
    sources: { existing_ids: [sources[0].id], allow_create: false },
  });
  const limited = await counts("", scoped.token);
  assert.equal(limited.member.visible_share_count, 1);
  assert.equal((await limited.list.json()).items.length, 1);
  const none = await f.createKey("alice", ["members:read", "sources:read"]);
  assert.equal((await counts("", none.token)).member.visible_share_count, 0);
  // A paused distribution remains discoverable; visibility does not imply downloadable.
  await f.db
    .prepare("UPDATE sources SET distribution_paused=1 WHERE id=?")
    .bind(sources[0].id)
    .run();
  assert.equal((await counts("alice")).member.visible_share_count, 2);
  await f.request(
    `/groups/${group.id}/members`,
    "owner",
    "PUT",
    { member_ids: [] },
    { "If-Match": '"2"' },
  );
  const removed = await counts("alice");
  assert.equal(removed.member.visible_share_count, 1);
  assert.equal((await removed.list.json()).items.length, 1);
  await f.db
    .prepare("UPDATE sources SET status='archived' WHERE id=?")
    .bind(sources[0].id)
    .run();
  assert.equal((await counts("alice")).member.visible_share_count, 0);
  const self = await counts("bob");
  assert.equal(self.member.visible_share_count, 2);
  assert.equal((await self.list.json()).items.length, 2);
  await f.db
    .prepare("UPDATE sources SET deleted_at=? WHERE id=?")
    .bind(new Date().toISOString(), sources[2].id)
    .run();
  assert.equal((await counts("bob")).member.visible_share_count, 1);
});

test("visible share count covers every source page", async (t) => {
  const f = await circleFixture(t);
  // Exercise pagination with a site allowance large enough for this fixture.
  await f.db.prepare("UPDATE usage_policy SET sources_per_member=100").run();
  for (let index = 0; index < 52; index++) {
    const response = await f.request("/sources", "bob", "POST", {
      name: `Shared ${index}`,
      kind: "manual",
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    });
    assert.equal(response.status, 201);
  }
  const members = await (await f.request("/members?q=bob", "alice")).json();
  assert.equal(members.items[0].visible_share_count, 52);
  const first = await (
    await f.request(
      `/sources?view=visible_shared&owner_id=${f.ids.bob}`,
      "alice",
    )
  ).json();
  assert.equal(first.items.length, 50);
  const second = await (
    await f.request(
      `/sources?view=visible_shared&owner_id=${f.ids.bob}&cursor=${first.next_cursor}`,
      "alice",
    )
  ).json();
  assert.equal(second.items.length, 2);
  assert.equal(second.next_cursor, null);
});
