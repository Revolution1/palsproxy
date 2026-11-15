import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("public member group labels include only active groups within the caller's read authority", async (t) => {
  const f = await circleFixture(t);
  const groups = [];
  for (const name of ["Travel", "Friends"]) {
    const group = await (
      await f.request("/groups", "owner", "POST", { name })
    ).json();
    assert.equal(
      (
        await f.request(
          `/groups/${group.id}/members`,
          "owner",
          "PUT",
          { member_ids: [f.ids.bob] },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
    groups.push(group);
  }
  const read = async (token?: string) => {
    const response = await f.request(
      "/members?q=bob",
      token ? "" : "alice",
      "GET",
      undefined,
      token ? { Authorization: "Bearer " + token } : {},
    );
    assert.equal(response.status, 200);
    return (await response.json()).items[0];
  };
  assert.deepEqual((await read()).groups, [
    { id: groups[1].id, name: "Friends" },
    { id: groups[0].id, name: "Travel" },
  ]);
  const policy = {
    ...f.policy,
    groups: { existing_ids: [groups[0].id], allow_create: false },
  };
  const directoryOnly = await f.createKey("alice", ["members:read"], policy);
  assert.deepEqual((await read(directoryOnly.token)).groups, []);
  const scoped = await f.createKey(
    "alice",
    ["members:read", "groups:read"],
    policy,
  );
  assert.deepEqual((await read(scoped.token)).groups, [
    { id: groups[0].id, name: "Travel" },
  ]);
  const unscoped = await f.createKey("alice", ["members:read", "groups:read"]);
  assert.deepEqual((await read(unscoped.token)).groups, []);
  assert.equal(
    (
      await f.request(
        `/groups/${groups[0].id}`,
        "owner",
        "PATCH",
        { name: "Trip", status: "active" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.deepEqual((await read(scoped.token)).groups, [
    { id: groups[0].id, name: "Trip" },
  ]);
  assert.equal(
    (
      await f.request(
        `/groups/${groups[0].id}`,
        "owner",
        "PATCH",
        { name: "Trip", status: "archived" },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  assert.deepEqual((await read(scoped.token)).groups, []);
  assert.deepEqual((await read()).groups, [
    { id: groups[1].id, name: "Friends" },
  ]);
  assert.equal(
    (
      await f.request(
        `/groups/${groups[1].id}/members`,
        "owner",
        "PUT",
        { member_ids: [] },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.deepEqual((await read()).groups, []);
  const admin = await (await f.request("/admin/members", "owner")).json();
  assert.equal(Object.hasOwn(admin.items[0], "groups"), false);
});
