import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("public directory filters active members by literal nickname and active group before pagination", async (t) => {
  const f = await circleFixture(t);
  await f.request("/me", "alice", "PATCH", { display_name: "Alice 100%_" });
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Travel" })
  ).json();
  assert.equal(
    (
      await f.request(
        `/groups/${group.id}/members`,
        "owner",
        "PUT",
        {
          member_ids: [f.ids.alice, f.ids.bob],
        },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const read = async (query: string, headers = {}) => {
    const response = await f.request(
      "/members" + query,
      "alice",
      "GET",
      undefined,
      headers,
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  for (const q of ["ALICE", "%_", "  Alice  "]) {
    const result = await read("?q=" + encodeURIComponent(q));
    assert.deepEqual(
      result.items.map((m: any) => m.id),
      [f.ids.alice],
    );
    assert.deepEqual(Object.keys(result.items[0]).sort(), [
      "avatar_hash",
    "bio",
      "display_name",
      "groups",
      "id",
      "role",
      "visible_share_count",
    ]);
  }
  assert.equal((await read("?group_id=" + group.id)).items.length, 2);
  assert.equal((await read(`?group_id=${group.id}&q=owner`)).items.length, 0);
  assert.equal(
    (await read("?group_id=" + crypto.randomUUID())).items.length,
    0,
  );
  for (const query of [
    "?q=" + "x".repeat(81),
    "?group_id=bad",
    "?email=alice",
  ]) {
    assert.equal((await f.request("/members" + query, "alice")).status, 400);
  }
  const key = await f.createKey("alice", ["members:read"]);
  const headers = { Authorization: "Bearer " + key.token };
  assert.equal((await read("?q=Alice", headers)).items.length, 1);
  assert.equal(
    (
      await f.request(
        "/members?group_id=" + group.id,
        "",
        "GET",
        undefined,
        headers,
      )
    ).status,
    403,
  );
  const scoped = await f.createKey("alice", ["members:read"], {
    ...f.policy,
    groups: { existing_ids: [group.id], allow_create: false },
  });
  assert.equal(
    (
      await read("?group_id=" + group.id, {
        Authorization: "Bearer " + scoped.token,
      })
    ).items.length,
    2,
  );
  await f.request(
    `/admin/members/${f.ids.bob}`,
    "owner",
    "PATCH",
    { role: "member", status: "suspended" },
    { "If-Match": '"1"' },
  );
  assert.equal((await read("?group_id=" + group.id)).items.length, 1);
  await f.request(
    `/groups/${group.id}`,
    "owner",
    "PATCH",
    { name: "Travel", status: "archived" },
    { "If-Match": '"2"' },
  );
  assert.equal((await read("?group_id=" + group.id)).items.length, 0);
  assert.equal((await read("")).items.length, 3);
  // More than one page of matching and nonmatching rows proves filtering precedes LIMIT.
  for (let index = 0; index < 105; index++) {
    await f.db
      .prepare(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
      )
      .bind(
        crypto.randomUUID(),
        `fixture${index}@example.invalid`,
        index < 52 ? "Match person" : "Other person",
        new Date().toISOString(),
      )
      .run();
  }
  const first = await read("?q=Match");
  assert.equal(first.items.length, 50);
  assert.ok(first.next_cursor);
  const second = await read("?q=Match&cursor=" + first.next_cursor);
  assert.equal(second.items.length, 2);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((m: any) => m.id)).size,
    52,
  );
  const spec = await (await f.request("/openapi.json")).json();
  assert.deepEqual(
    spec.paths["/api/v1/members"].get.parameters
      .filter((p: any) => p.in === "query")
      .map((p: any) => p.name)
      .sort(),
    ["cursor", "group_id", "q"],
  );
});
