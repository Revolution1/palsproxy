import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
const node = {
  name: "Synthetic",
  protocol: "ss",
  server: "example.invalid",
  port: 443,
  cipher: "aes-128-gcm",
  password: "synthetic-filter-only",
};
test("source search and classifications filter all authorized rows before pagination", async (t) => {
  const f = await circleFixture(t);
  await f.db.prepare("UPDATE usage_policy SET sources_per_member=100").run();
  const owned: any[] = [];
  for (let index = 0; index < 53; index++) {
    const response = await f.request("/sources", "alice", "POST", {
      name: `Fixture ${index}`,
      kind: "manual",
      nodes: [node],
    });
    assert.equal(response.status, 201);
    owned.push(await response.json());
  }
  owned.sort((a, b) => a.id.localeCompare(b.id));
  const target = owned.at(-1)!;
  const edit = {
    name: "Find beyond first page %_",
    sharing: target.sharing,
    status: "active",
    record: target.record,
  };
  assert.equal(
    (
      await f.request(`/sources/${target.id}`, "alice", "PATCH", edit, {
        "If-Match": '"1"',
      })
    ).status,
    200,
  );
  const first = await (await f.request("/sources?view=mine", "alice")).json();
  assert.equal(first.items.length, 50);
  assert.ok(!first.items.some((source: any) => source.id === target.id));
  const found = await (
    await f.request(
      "/sources?view=mine&q=find%20beyond&kind=manual&status=active",
      "alice",
    )
  ).json();
  assert.deepEqual(
    found.items.map((source: any) => source.id),
    [target.id],
  );
  const next = await (
    await f.request(
      `/sources?view=mine&kind=manual&cursor=${first.next_cursor}`,
      "alice",
    )
  ).json();
  assert.equal(next.items.length, 3);
  assert.ok(next.items.some((source: any) => source.id === target.id));
  assert.equal(
    (await (await f.request("/sources?q=%25_", "alice")).json()).items.length,
    1,
    "SQL wildcard characters are literal search text",
  );
  const shared = await (
    await f.request("/sources", "bob", "POST", {
      name: "Bob shared",
      kind: "manual",
      nodes: [node],
      sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    })
  ).json();
  const privateResponse = await f.request("/sources", "bob", "POST", {
    name: "Bob private",
    kind: "manual",
    nodes: [node],
  });
  assert.equal(privateResponse.status, 201);
  assert.deepEqual(
    (
      await (await f.request("/sources?view=friends", "alice")).json()
    ).items.map((source: any) => source.id),
    [shared.id],
  );
  assert.deepEqual(
    (await (await f.request("/sources?view=shared", "bob")).json()).items.map(
      (source: any) => source.id,
    ),
    [shared.id],
  );
  assert.equal(
    (
      await (
        await f.request(`/sources?owner_id=${f.ids.bob}&q=private`, "alice")
      ).json()
    ).items.length,
    0,
  );
  const key = await f.createKey("alice", ["sources:read"], {
    ...f.policy,
    sources: { existing_ids: [target.id], allow_create: false },
  });
  assert.deepEqual(
    (await (await f.request("/sources?view=mine", key.token)).json()).items.map(
      (source: any) => source.id,
    ),
    [target.id],
  );
  assert.equal(
    (await (await f.request("/sources?view=friends", key.token)).json()).items
      .length,
    0,
  );
  assert.equal((await f.request("/sources?view=invalid", "alice")).status, 400);
  assert.equal(
    (await f.request("/sources?view=invalid", "anonymous")).status,
    401,
  );
  assert.equal(
    (await f.request("/sources?q=" + "x".repeat(81), "alice")).status,
    400,
  );
});
