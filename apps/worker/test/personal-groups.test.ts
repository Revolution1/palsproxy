import test from "node:test";
import assert from "node:assert/strict";
import { sourceSchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";

test("personal rosters and sharing stay private across members, keys and admins", async (t) => {
  const f = await circleFixture(t);
  const create = async (who: string) => {
    const res = await f.request("/groups", who, "POST", { name: "Friends" });
    assert.equal(res.status, 201);
    return (await res.json()).id;
  };
  const mine = await create("alice"),
    other = await create("owner");
  const roster = (who: string, revision: number, member_ids: string[]) =>
    f.request(
      `/groups/${mine}/members`,
      who,
      "PUT",
      { member_ids },
      { "If-Match": `"${revision}"` },
    );
  assert.equal((await roster("alice", 1, [f.ids.bob])).status, 200);
  for (const who of [
    "owner",
    "admin",
    "bob",
    (await f.createKey("owner")).token,
  ]) {
    assert.ok(!(await (await f.request("/groups", who)).text()).includes(mine));
    assert.equal((await roster(who, 2, [])).status, 409);
  }
  const input = {
    name: "Friends only",
    kind: "manual",
    nodes: [
      {
        name: "Example",
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-secret",
      },
    ],
    sharing: {
      visibility: "groups",
      groups: [{ id: mine }],
      excluded_member_ids: [f.ids.admin],
    },
  };
  assert.equal(
    (await f.request("/sources", "owner", "POST", input)).status,
    409,
  );
  const source = sourceSchema.parse(
    await (await f.request("/sources", "alice", "POST", input)).json(),
  );
  assert.deepEqual(source.sharing, input.sharing);
  const path = "/sources/" + source.id;
  const shared = sourceSchema.parse(
    await (await f.request(path, "bob")).json(),
  );
  assert.deepEqual(shared.sharing, {
    visibility: "groups",
    groups: [],
    excluded_member_ids: [],
  });
  assert.ok(
    !(await (await f.request("/sources", "bob")).text()).includes(mine),
  );
  assert.equal((await roster("alice", 2, [])).status, 200);
  assert.equal((await f.request(path, "bob")).status, 404);
  // An old cross-owner reference must never grant access.
  await f.db
    .prepare(
      "INSERT INTO member_group_members(group_id,member_id) VALUES (?,?)",
    )
    .bind(other, f.ids.bob)
    .run();
  await f.db
    .prepare("UPDATE sources SET sharing=? WHERE id=?")
    .bind(
      JSON.stringify({ ...input.sharing, groups: [{ id: other }] }),
      source.id,
    )
    .run();
  assert.equal((await f.request(path, "bob")).status, 404);
});

test("a group announcement uses only the publishing administrator's personal roster", async (t) => {
  const f = await circleFixture(t);
  const group = await (
    await f.request("/groups", "admin", "POST", { name: "Team" })
  ).json();
  const input = {
    title: "Team news",
    body: "Private",
    audience: "groups",
    group_ids: [group.id],
  };
  const post = (who: string) => f.request("/admin/notices", who, "POST", input);
  assert.equal((await post("owner")).status, 409);
  const notice = await (await post("admin")).json();
  assert.ok(notice.id);
  assert.ok(
    !(await (await f.request("/admin/notices", "owner")).text()).includes(
      group.id,
    ),
  );
  const publish = (who: string) =>
    f.request(
      "/admin/notices/" + notice.id + "/publish",
      who,
      "POST",
      {},
      { "If-Match": '"1"' },
    );
  assert.equal((await publish("owner")).status, 409);
  assert.equal((await publish("admin")).status, 200);
  const read = async () =>
    (await (await f.request("/notices", "bob")).json()).items;
  assert.deepEqual(await read(), []);
  await f.db
    .prepare(
      "INSERT INTO member_group_members(group_id,member_id) VALUES (?,?)",
    )
    .bind(group.id, f.ids.bob)
    .run();
  const visible = await read();
  assert.equal(visible[0].id, notice.id);
  assert.ok(!JSON.stringify(visible).includes(group.id));
  await f.db
    .prepare("UPDATE notices SET created_by=? WHERE id=?")
    .bind(f.ids.owner, notice.id)
    .run();
  assert.deepEqual(await read(), []);
});
