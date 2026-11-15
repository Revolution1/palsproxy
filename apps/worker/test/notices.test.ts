import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import {
  noticeSchema,
  noticeListSchema,
  publishedNoticeListSchema,
} from "@palsproxy/contracts";
const input = {
  title: "Maintenance",
  body: "Plain text <script>alert(1)</script>",
  audience: "all",
  group_ids: [],
};
test("notice lifecycle is private until publication and withdrawal revokes new reads", async (t) => {
  const f = await circleFixture(t),
    headers = { "Idempotency-Key": crypto.randomUUID() };
  assert.equal(
    (await f.request("/admin/notices", "alice", "POST", input)).status,
    403,
  );
  const response = await f.request(
    "/admin/notices",
    "owner",
    "POST",
    input,
    headers,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const n = noticeSchema.parse(await response.json());
  assert.equal(n.status, "draft");
  assert.deepEqual(
    await (
      await f.request("/admin/notices", "owner", "POST", input, headers)
    ).json(),
    n,
  );
  const member = await f.request("/notices", "alice");
  assert.match(member.headers.get("cache-control")!, /no-store/);
  assert.equal(
    publishedNoticeListSchema.parse(await member.json()).items.length,
    0,
  );
  assert.equal((await f.request("/admin/notices", "alice")).status, 403);
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id + "/publish",
        "owner",
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  let list = publishedNoticeListSchema.parse(
    await (await f.request("/notices", "alice")).json(),
  );
  assert.equal(list.items[0].body, input.body);
  assert.equal("created_by" in list.items[0], false);
  assert.equal("group_ids" in list.items[0], false);
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id,
        "owner",
        "PATCH",
        { ...input, title: "Invisible edit" },
        { "If-Match": '"2"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id + "/withdraw",
        "owner",
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id + "/withdraw",
        "admin",
        "POST",
        {},
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await f.request("/notices", "alice")).json()).items.length,
    0,
  );
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id,
        "owner",
        "PATCH",
        { ...input, title: "Edited draft" },
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  const managed = noticeListSchema.parse(
    await (await f.request("/admin/notices", "owner")).json(),
  );
  assert.equal(managed.items[0].title, "Edited draft");
  assert.equal(managed.items[0].status, "withdrawn");
  assert.equal(
    (await f.request("/admin/notices", "owner", "POST", input, headers)).status,
    409,
  );
  const audit = await (
    await f.request("/admin/audit?object=notice", "owner")
  ).json();
  assert.ok(
    audit.items.some(
      (e: { action: string; request_id: string | null }) =>
        e.action === "notice.published" && e.request_id,
    ),
  );
});
test("notice group audiences follow current membership and keys cannot widen reads", async (t) => {
  const f = await circleFixture(t);
  const group = await (
    await f.request("/groups", "owner", "POST", { name: "Selected friends" })
  ).json();
  await f.db
    .prepare("INSERT INTO member_group_members(group_id,member_id) VALUES(?,?)")
    .bind(group.id, f.ids.alice)
    .run();
  const adminKey = await f.createKey("owner", ["site:manage"]);
  const reader = await f.createKey("alice", ["notices:read"]);
  const r = await f.request("/admin/notices", adminKey.token, "POST", {
    ...input,
    audience: "groups",
    group_ids: [group.id],
  });
  assert.equal(r.status, 201, await r.clone().text());
  const n = await r.json();
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id + "/publish",
        adminKey.token,
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await f.request("/notices", reader.token)).json()).items.length,
    1,
  );
  assert.equal(
    (await (await f.request("/notices", "bob")).json()).items.length,
    0,
  );
  assert.equal((await f.request("/admin/notices", reader.token)).status, 403);
  await f.db
    .prepare(
      "DELETE FROM member_group_members WHERE group_id=? AND member_id=?",
    )
    .bind(group.id, f.ids.alice)
    .run();
  assert.equal(
    (await (await f.request("/notices", reader.token)).json()).items.length,
    0,
  );
  await f.db
    .prepare("UPDATE member_groups SET status='archived' WHERE id=?")
    .bind(group.id)
    .run();
  const bad = await f.request("/admin/notices", "owner", "POST", {
    ...input,
    audience: "groups",
    group_ids: [group.id],
  });
  assert.equal(bad.status, 409);
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind("[]", adminKey.key.id)
    .run();
  assert.equal(
    (
      await f.request(
        "/admin/notices/" + n.id + "/withdraw",
        adminKey.token,
        "POST",
        {},
        { "If-Match": '"2"' },
      )
    ).status,
    403,
  );
});
