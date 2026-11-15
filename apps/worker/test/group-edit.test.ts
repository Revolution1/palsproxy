import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("group edits atomically save name and members while preserving legacy writes and authorization", async (t) => {
  const f = await circleFixture(t);
  const spec = await (await f.request("/openapi.json", "")).json();
  const inputSchema =
    spec.paths["/api/v1/groups/{id}"].patch.requestBody.content[
      "application/json"
    ].schema;
  assert.ok(inputSchema.properties.member_ids);
  assert.equal(inputSchema.required.includes("member_ids"), false);
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Before" })
  ).json();
  const path = `/groups/${group.id}`;
  const read = async () =>
    (await (await f.request("/groups", "owner")).json()).items.find(
      (g: any) => g.id === group.id,
    );
  const edit = (
    revision: number,
    input: unknown,
    who = "owner",
    token?: string,
  ) =>
    f.request(path, who, "PATCH", input, {
      "If-Match": `"${revision}"`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });
  const combined = {
    name: "After",
    status: "active",
    member_ids: [f.ids.alice, f.ids.bob],
  };
  assert.equal((await edit(1, combined, "alice")).status, 403);
  const outside = await f.createKey("owner", ["groups:manage"], {
    ...f.policy,
    groups: { existing_ids: [], allow_create: false },
  });
  assert.equal((await edit(1, combined, "", outside.token)).status, 403);
  const allowed = await f.createKey("owner", ["groups:manage"], {
    ...f.policy,
    groups: { existing_ids: [group.id], allow_create: false },
  });
  assert.equal((await edit(1, combined, "", allowed.token)).status, 200);
  let stored = await read();
  assert.equal(stored.name, "After");
  assert.equal(stored.revision, 2);
  assert.deepEqual(stored.member_ids, [...combined.member_ids].sort());
  assert.equal(
    (await edit(1, { ...combined, name: "Stale", member_ids: [] })).status,
    409,
  );
  assert.deepEqual(await read(), stored);
  assert.equal(
    (
      await edit(2, {
        ...combined,
        name: "Invalid",
        member_ids: [crypto.randomUUID()],
      })
    ).status,
    409,
  );
  assert.deepEqual(await read(), stored);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.admin)
    .run();
  assert.equal(
    (await edit(2, { ...combined, member_ids: [f.ids.admin] })).status,
    409,
  );
  assert.deepEqual(await read(), stored);
  assert.equal(
    (await edit(2, { ...combined, member_ids: [f.ids.alice, f.ids.alice] }))
      .status,
    400,
  );
  assert.equal(
    (await edit(2, { name: "Renamed", status: "active" })).status,
    200,
  );
  stored = await read();
  assert.equal(stored.name, "Renamed");
  assert.deepEqual(stored.member_ids, [...combined.member_ids].sort());
  assert.equal(
    (await edit(3, { ...combined, status: "archived" })).status,
    400,
  );
  assert.equal(
    (await edit(3, { name: "Archived", status: "archived" })).status,
    200,
  );
  assert.equal((await edit(4, combined)).status, 409);
  assert.equal((await read()).name, "Archived");
  assert.equal(
    (await edit(4, { name: "Restored", status: "active" })).status,
    200,
  );
  assert.equal(
    (await edit(5, { name: "Empty", status: "active", member_ids: [] })).status,
    200,
  );
  assert.deepEqual((await read()).member_ids, []);
  assert.equal(
    (
      await f.request(
        path + "/members",
        "owner",
        "PUT",
        { member_ids: [f.ids.bob] },
        { "If-Match": '"6"' },
      )
    ).status,
    200,
  );
  assert.deepEqual((await read()).member_ids, [f.ids.bob]);
});
