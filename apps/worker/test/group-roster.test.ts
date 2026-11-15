import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("group preview and full roster use active public members, complete pagination and explicit key scopes", async (t) => {
  const f = await circleFixture(t);
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Travel" })
  ).json();
  const ids: string[] = [];
  for (let index = 0; index < 52; index++) {
    const id = crypto.randomUUID();
    ids.push(id);
    await f.db
      .prepare(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
      )
      .bind(
        id,
        `roster${index}@example.invalid`,
        `Friend ${String(index).padStart(2, "0")}`,
        new Date().toISOString(),
      )
      .run();
  }
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}/members`,
        "owner",
        "PUT",
        { member_ids: ids },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const list = async (who: string, token?: string) =>
    (
      await (
        await f.request(
          "/groups",
          who,
          "GET",
          undefined,
          token ? { Authorization: "Bearer " + token } : {},
        )
      ).json()
    ).items;
  const publicGroup = (await list("alice"))[0];
  assert.equal(publicGroup.member_ids.length, 52);
  assert.deepEqual(
    publicGroup.member_preview.map((m: any) => m.display_name),
    ["Friend 00", "Friend 01", "Friend 02"],
  );
  assert.deepEqual(Object.keys(publicGroup.member_preview[0]).sort(), [
    "avatar_hash",
    "display_name",
    "id",
  ]);
  const first = await (
    await f.request(`/members?group_id=${group.id}`, "alice")
  ).json();
  assert.equal(first.items.length, 50);
  const second = await (
    await f.request(
      `/members?group_id=${group.id}&cursor=${first.next_cursor}`,
      "alice",
    )
  ).json();
  assert.equal(second.items.length, 2);
  assert.equal(
    new Set([...first.items, ...second.items].map((m: any) => m.id)).size,
    52,
  );
  const policy = {
    ...f.policy,
    groups: { existing_ids: [group.id], allow_create: false },
  };
  const groupOnly = await f.createKey("alice", ["groups:read"], policy);
  assert.deepEqual((await list("", groupOnly.token))[0].member_preview, []);
  const reader = await f.createKey(
    "alice",
    ["groups:read", "members:read"],
    policy,
  );
  assert.equal((await list("", reader.token))[0].member_preview.length, 3);
  const noResource = await f.createKey("alice", [
    "groups:read",
    "members:read",
  ]);
  assert.deepEqual(await list("", noResource.token), []);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(ids[0])
    .run();
  assert.equal((await list("alice"))[0].member_ids.length, 51);
  assert.equal(
    (await list("alice"))[0].member_preview[0].display_name,
    "Friend 01",
  );
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}`,
        "owner",
        "PATCH",
        { name: "Travel", status: "archived" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.deepEqual(await list("alice"), []);
  assert.equal(
    (await (await f.request(`/members?group_id=${group.id}`, "alice")).json())
      .items.length,
    0,
  );
  assert.equal(
    (await (await f.request(`/members?group_id=${group.id}`, "owner")).json())
      .items.length,
    50,
  );
  assert.equal((await list("owner"))[0].member_ids.length, 51);
});
