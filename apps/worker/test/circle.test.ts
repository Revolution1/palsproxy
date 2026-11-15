import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { CircleService } from "../src/services/circle.ts";
import { digest } from "../src/services/setup.ts";

test("directory is available to members without private fields; administration and origins are enforced", async (t) => {
  const f = await circleFixture(t);
  assert.equal((await f.request("/members", "unknown")).status, 401);
  const directory = await (await f.request("/members", "alice")).json();
  assert.equal(directory.items.length, 4);
  for (const m of directory.items)
    assert.deepEqual(Object.keys(m).sort(), ["avatar_hash", "bio", "display_name", "groups", "id", "role", "visible_share_count"]);
  assert.equal((await f.request("/admin/members", "alice")).status, 403);
  assert.equal(
    (await f.request("/groups", "alice", "POST", { name: "forbidden" })).status,
    403,
  );
  assert.equal(
    (
      await f.request(
        "/groups",
        "owner",
        "POST",
        { name: "bad" },
        { Origin: "https://wrong.test" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await f.request("/me", "alice", "PATCH", { display_name: "Alice New" }))
      .status,
    200,
  );
  assert.equal(
    (
      await f.request("/me", "alice", "PATCH", {
        display_name: "x",
        role: "owner",
      })
    ).status,
    400,
  );
  const spec = await (await f.request("/openapi.json")).json();
  assert.ok(spec.paths["/api/v1/groups"].get);
  assert.ok(spec.paths["/api/v1/groups"].post);
  assert.ok(spec.paths["/api/v1/admin/site"].get);
  assert.ok(spec.paths["/api/v1/admin/site"].patch);
});
test("last owner cannot be disabled/demoted; concurrent owner changes preserve an active owner", async (t) => {
  const f = await circleFixture(t);
  const patch = (id: string, body: unknown, who = "owner", rev = 1) =>
    f.request("/admin/members/" + id, who, "PATCH", body, {
      "If-Match": `"${rev}"`,
    });
  assert.equal(
    (await patch(f.ids.owner, { role: "member", status: "active" })).status,
    409,
  );
  assert.equal(
    (await patch(f.ids.owner, { role: "owner", status: "suspended" })).status,
    409,
  );
  assert.equal(
    (await patch(f.ids.admin, { role: "member", status: "active" }, "admin"))
      .status,
    403,
  );
  assert.equal(
    (await patch(f.ids.bob, { role: "owner", status: "active" })).status,
    200,
  );
  const results = await Promise.all([
    patch(f.ids.owner, { role: "member", status: "active" }),
    patch(f.ids.bob, { role: "member", status: "active" }, "bob", 2),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM members WHERE role='owner' AND status='active'",
      )
      .first<{ n: number }>())!.n,
    1,
  );
});
test("suspension atomically revokes sessions and keys; restoring membership cannot revive them", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("alice", ["members:read"]);
  assert.equal((await f.request("/members", key.token)).status, 200);
  assert.equal(
    (
      await f.request(
        "/admin/members/" + f.ids.alice,
        "owner",
        "PATCH",
        { role: "member", status: "suspended" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal((await f.request("/members", key.token)).status, 401);
  assert.equal((await f.request("/members", "alice")).status, 401);
  assert.equal(
    (
      await f.request(
        "/admin/members/" + f.ids.alice,
        "owner",
        "PATCH",
        { role: "member", status: "active" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.equal((await f.request("/members", key.token)).status, 401);
  assert.equal((await f.request("/members", "alice")).status, 401);
});
test("groups use revisions, reject invalid members atomically and hide archived groups from ordinary members", async (t) => {
  const f = await circleFixture(t);
  const g = await (
    await f.request("/groups", "owner", "POST", { name: "Family" })
  ).json();
  assert.equal(
    (
      await f.request(
        `/groups/${g.id}/members`,
        "owner",
        "PUT",
        { member_ids: [f.ids.alice, f.ids.bob] },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        `/groups/${g.id}/members`,
        "owner",
        "PUT",
        { member_ids: [] },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        `/groups/${g.id}/members`,
        "owner",
        "PUT",
        { member_ids: [crypto.randomUUID()] },
        { "If-Match": '"2"' },
      )
    ).status,
    409,
  );
  let row = (await (await f.request("/groups", "alice")).json()).items[0];
  assert.equal(row.revision, 2);
  assert.equal(row.member_ids.length, 2);
  assert.equal(
    (
      await f.request(
        `/groups/${g.id}`,
        "owner",
        "PATCH",
        { name: "Family", status: "archived" },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await f.request("/groups", "alice")).json()).items.length,
    0,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM auth_transaction_guards")
      .first<{ n: number }>())!.n,
    0,
  );
});
test("API keys enforce scopes, explicit IDs and creation policy; newly created group IDs are atomically granted", async (t) => {
  const f = await circleFixture(t);
  const readonly = await f.createKey("alice", ["members:read"]);
  assert.equal((await f.request("/members", readonly.token)).status, 200);
  assert.equal((await f.request("/groups", readonly.token)).status, 403);
  assert.equal((await f.request("/api-keys", readonly.token)).status, 403);
  assert.equal(
    (
      await f.request("/api-keys", "alice", "POST", {
        name: "escalation",
        scopes: ["members:manage"],
        resource_policy: f.policy,
        expires_in_days: 7,
      })
    ).status,
    403,
  );
  const key = await f.createKey("admin", ["groups:read", "groups:manage"], {
    ...f.policy,
    groups: { existing_ids: [], allow_create: true },
  });
  const other = await (
    await f.request("/groups", "owner", "POST", { name: "Other" })
  ).json();
  const responses = await Promise.all(
    ["A", "B"].map((name) => f.request("/groups", key.token, "POST", { name })),
  );
  assert.deepEqual(
    responses.map((r) => r.status),
    [201, 201],
  );
  const groups = await (await f.request("/groups", key.token)).json();
  assert.equal(groups.items.length, 2);
  assert.ok(!groups.items.some((g: { id: string }) => g.id === other.id));
  assert.equal(
    (
      await f.request(
        `/groups/${other.id}`,
        key.token,
        "PATCH",
        { name: "Hijacked", status: "active" },
        { "If-Match": '"1"' },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request(
        "/api-keys/" + key.key.id + "/revoke",
        "alice",
        "POST",
        {},
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        "/api-keys/" + key.key.id + "/revoke",
        "admin",
        "POST",
        {},
      )
    ).status,
    200,
  );
  assert.equal((await f.request("/groups", key.token)).status, 401);
  const stored = await f.db
    .prepare("SELECT token_hash FROM api_keys WHERE id=?")
    .bind(readonly.key.id)
    .first<{ token_hash: string }>();
  assert.equal(stored!.token_hash, await digest(readonly.token));
  const listed = JSON.stringify(
    await (await f.request("/api-keys", "alice")).json(),
  );
  assert.ok(!listed.includes(readonly.token));
  assert.ok(!listed.includes("token_hash"));
});
test("role demotion and transaction-time credential revocation cannot leave old authority active", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("admin", ["site:manage"]);
  assert.equal((await f.request("/admin/site", key.token)).status, 200);
  assert.equal(
    (
      await f.request(
        "/admin/members/" + f.ids.admin,
        "owner",
        "PATCH",
        { role: "member", status: "active" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal((await f.request("/admin/site", key.token)).status, 403);
  const hash = await digest(f.cookies.owner.split("=")[1]);
  const stale = new CircleService(f.env, {
    id: f.ids.owner,
    role: "owner",
    kind: "session",
    hash,
    created_at: Math.floor(Date.now() / 1000),
  });
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE token_hash=?")
    .bind(hash)
    .run();
  await assert.rejects(
    () => stale.createGroup("Must not be created", crypto.randomUUID()),
    (e) => e instanceof Error && "code" in e && e.code === "revision_conflict",
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM member_groups")
      .first<{ n: number }>())!.n,
    0,
  );
});

test("key expiry, recent authentication, member target scope and site revision checks hold", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("owner", ["members:manage", "site:manage"], {
      ...f.policy,
      members: { existing_ids: [f.ids.alice] },
    });
  const list = await (await f.request("/admin/members", key.token)).json();
  assert.deepEqual(
    list.items.map((m: { id: string }) => m.id),
    [f.ids.alice],
  );
  assert.equal(
    (
      await f.request(
        "/admin/members/" + f.ids.bob,
        key.token,
        "PATCH",
        { role: "member", status: "suspended" },
        { "If-Match": '"1"' },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request(
        "/admin/site",
        key.token,
        "PATCH",
        { site_name: "Renamed" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(
        "/admin/site",
        key.token,
        "PATCH",
        { site_name: "Stale" },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (await (await f.request("/admin/site")).json()).site_name,
    "Renamed",
  );
  await f.db
    .prepare("UPDATE api_keys SET expires_at=1 WHERE id=?")
    .bind(key.key.id)
    .run();
  assert.equal((await f.request("/admin/site", key.token)).status, 401);
  await f.db
    .prepare("UPDATE sessions SET created_at=1 WHERE member_id=?")
    .bind(f.ids.owner)
    .run();
  assert.equal(
    (
      await f.request("/api-keys", "owner", "POST", {
        name: "Stale auth",
        scopes: ["members:read"],
        resource_policy: f.policy,
        expires_in_days: 1,
      })
    ).status,
    401,
  );
  assert.equal((await f.request("/members", "owner")).status, 200);
});
test("member pagination has a bounded stable cursor and no lost or repeated rows", async (t) => {
  const f = await circleFixture(t);
  await f.db.batch(
    Array.from({ length: 60 }, (_, i) =>
      f.db
        .prepare(
          "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,'member','active',?)",
        )
        .bind(
          crypto.randomUUID(),
          `page${i}@example.invalid`,
          `Page ${i}`,
          new Date().toISOString(),
        ),
    ),
  );
  const first = await (await f.request("/members", "alice")).json();
  assert.equal(first.items.length, 50);
  assert.ok(first.next_cursor);
  const second = await (
    await f.request("/members?cursor=" + first.next_cursor, "alice")
  ).json();
  assert.equal(second.items.length, 14);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((m) => m.id)).size,
    64,
  );
  assert.equal((await f.request("/members?cursor=bad", "alice")).status, 400);
});

test("group auto-grant capacity is enforced atomically without corrupting a key policy", async (t) => {
  const f = await circleFixture(t),
    key = await f.createKey("owner", ["groups:read", "groups:manage"], {
      ...f.policy,
      groups: {
        existing_ids: Array.from({ length: 99 }, () => crypto.randomUUID()),
        allow_create: true,
      },
    });
  const results = await Promise.all(
    ["Last A", "Last B"].map((name) =>
      f.request("/groups", key.token, "POST", { name }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const stored = await f.db
    .prepare("SELECT resource_policy FROM api_keys WHERE id=?")
    .bind(key.key.id)
    .first<{ resource_policy: string }>();
  assert.equal(
    JSON.parse(stored!.resource_policy).groups.existing_ids.length,
    100,
  );
  const groups = await (await f.request("/groups", key.token)).json();
  assert.equal(groups.items.length, 1);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM member_groups")
      .first<{ n: number }>())!.n,
    1,
  );
});

test("API key usage records accepted scope checks without recording rejected credentials", async (t) => {
  const f = await circleFixture(t);
  const key = await f.createKey("alice", ["members:read"]);
  const read = async () => (await (await f.request("/api-keys", "alice")).json()).items.find((item: {id: string}) => item.id === key.key.id);
  assert.equal((await read()).last_used_at, null);
  assert.equal((await f.request("/groups", key.token)).status, 403);
  assert.equal((await read()).last_used_at, null);
  assert.equal((await f.request("/members", key.token)).status, 200);
  const used = (await read()).last_used_at;
  assert.equal(typeof used, "number");
  assert.ok(used > 0);
  await f.db.prepare("UPDATE api_keys SET revoked_at=? WHERE id=?").bind(used, key.key.id).run();
  assert.equal((await f.request("/members", key.token)).status, 401);
  assert.equal((await read()).last_used_at, used);
});

test("managed member filters combine before pagination without widening key or public access", async (t) => {
  const f = await circleFixture(t);
  const response = await f.request("/admin/members?role=member&status=active&q=alice", "owner");
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].role, "member");
  assert.equal(typeof result.items[0].created_at, "string");
  assert.equal((await f.request("/admin/members?role=invalid", "owner")).status, 400);
  assert.equal((await f.request("/members?status=suspended", "alice")).status, 400);
  assert.equal((await f.request("/admin/members?role=member", "alice")).status, 403);
  const key = await f.createKey("owner", ["members:manage"]);
  const restricted = await (await f.request("/admin/members?role=member", key.token)).json();
  assert.deepEqual(restricted.items, []);
});

test("invitation recovery returns only creator's active encrypted receipt", async (t) => {
  const f = await circleFixture(t);
  const created = await (await f.request("/invitations", "owner", "POST", {})).json();
  const path = "/invitations/" + created.id + "/reveal";
  const response = await f.request(path, "owner", "POST", {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  assert.deepEqual(await response.json(), created);
  assert.equal((await f.request(path, "admin", "POST", {})).status, 409);
  assert.equal((await f.request(path, "alice", "POST", {})).status, 403);
  const key = await f.createKey("owner", ["invitations:manage"]);
  assert.equal((await f.request(path, key.token, "POST", {})).status, 403);
  await f.request("/invitations/" + created.id + "/revoke", "owner", "POST", {});
  assert.equal((await f.request(path, "owner", "POST", {})).status, 409);
});

test("invitation recovery respects receipt lifetime, consumption and recent login", async (t) => {
  const f = await circleFixture(t);
  for (const condition of ["receipt", "consumed", "expired"]) {
    const created = await (await f.request("/invitations", "owner", "POST", {})).json();
    const now = Math.floor(Date.now() / 1000);
    if (condition === "receipt") await f.db.prepare("UPDATE operation_receipts SET expires_at=? WHERE resource_kind='invitation' AND resource_id=?").bind(now - 1, created.id).run();
    if (condition === "consumed") await f.db.prepare("UPDATE invitations SET consumed_at=? WHERE id=?").bind(now, created.id).run();
    if (condition === "expired") await f.db.prepare("UPDATE invitations SET expires_at=? WHERE id=?").bind(now - 1, created.id).run();
    assert.equal((await f.request("/invitations/" + created.id + "/reveal", "owner", "POST", {})).status, 409, condition);
  }
  const created = await (await f.request("/invitations", "owner", "POST", {})).json();
  await f.db.prepare("UPDATE sessions SET created_at=? WHERE member_id=?").bind(Math.floor(Date.now()/1000)-601, f.ids.owner).run();
  const denied = await f.request("/invitations/" + created.id + "/reveal", "owner", "POST", {});
  assert.equal(denied.status, 401);
  assert.match(await denied.text(), /reauthentication_required/);
});

test("site preferences persist and legacy name updates preserve settings", async (t) => {
  const f = await circleFixture(t);
  let current = await (await f.request("/admin/site", "owner")).json();
  const patch = (input: unknown, who = "owner", rev = current.revision) => f.request("/admin/site", who, "PATCH", input, {"If-Match": '"'+rev+'"'});
  const preferences = {site_name:"Pals", description:"Friends only", help_url:"https://example.invalid/help", default_language:"en", timezone:"UTC"};
  assert.equal((await patch(preferences)).status, 200);
  current = await (await f.request("/admin/site", "owner")).json();
  for (const [key,value] of Object.entries(preferences)) assert.equal(current[key], value);
  const status = await (await f.request("/system/status", "unknown")).json();
  assert.equal(status.default_language, "en"); assert.equal(status.timezone, "UTC");
  assert.equal(status.description, "Friends only");
  assert.equal((await patch({site_name:"Renamed"})).status, 200);
  current = await (await f.request("/admin/site", "owner")).json();
  assert.equal(current.description, preferences.description);
  assert.equal(current.timezone, "UTC");
  assert.equal((await patch({...preferences, help_url:"javascript:alert(1)"})).status, 400);
  assert.equal((await patch({...preferences, timezone:"invalid/timezone"})).status, 400);
  assert.equal((await patch(preferences, "alice")).status, 403);
  const key = await f.createKey("owner", ["members:read"]);
  assert.equal((await patch(preferences, key.token)).status, 403);
  assert.equal((await patch(preferences, "owner", current.revision-1)).status, 409);
});
