import test from "node:test";
import assert from "node:assert/strict";
import { adminAuditSchema, activitySchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
test("administrative audit filters, cursor, safe fields, request correlation and authorization", async (t) => {
  const f = await circleFixture(t),
    resource = crypto.randomUUID();
  await f.db.batch(
    Array.from({ length: 55 }, (_, i) =>
      f.db
        .prepare(
          "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          f.ids.alice,
          "source.sync_failed",
          resource,
          new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString(),
        ),
    ),
  );
  const path =
    "/admin/audit?object=source&actor_id=" +
    f.ids.alice +
    "&result=failed&resource_id=" +
    resource;
  const response = await f.request(path, "owner");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  const first = adminAuditSchema.parse(await response.json());
  assert.equal(first.items.length, 50);
  assert.ok(first.next_cursor);
  assert.equal(first.items[0].actor_name, "alice");
  assert.equal(first.items[0].request_id, null);
  assert.equal(first.items[0].target, null);
  const second = adminAuditSchema.parse(
    await (
      await f.request(path + "&cursor=" + first.next_cursor, "admin")
    ).json(),
  );
  assert.equal(second.items.length, 5);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((x) => x.id)).size,
    55,
  );
  assert.equal((await f.request(path, "bob")).status, 403);
  const personal = activitySchema.parse(
    await (await f.request("/activity?resource_id=" + resource, "bob")).json(),
  );
  assert.equal(personal.items.length, 0);
  const denied = await f.createKey("owner", ["activity:read"]);
  assert.equal((await f.request(path, denied.token)).status, 403);
  const allowed = await f.createKey("admin", ["site:manage"]);
  assert.equal((await f.request(path, allowed.token)).status, 200);
  await f.db
    .prepare("UPDATE members SET role='member' WHERE id=?")
    .bind(f.ids.admin)
    .run();
  assert.equal((await f.request(path, allowed.token)).status, 403);
  for (const filter of [
    "result=nope",
    "actor_id=nope",
    "from=2026-11-02T00:00:00Z&to=2026-11-01T00:00:00Z",
    "cursor=nope",
    "secret=true",
  ])
    assert.equal(
      (await f.request("/admin/audit?" + filter, "owner")).status,
      400,
    );
  const invitation = await f.request("/invitations", "owner", "POST", {});
  const body = await invitation.json();
  assert.equal(invitation.status, 201);
  const audit = adminAuditSchema.parse(
    await (
      await f.request("/admin/audit?resource_id=" + body.id, "owner")
    ).json(),
  );
  assert.equal(
    audit.items[0].request_id,
    invitation.headers.get("x-request-id"),
  );
  assert.ok(audit.items[0].request_id);
  const serialized = JSON.stringify(audit);
  assert.ok(!serialized.includes(body.url));
  assert.ok(!serialized.includes("normalized_email"));
});
