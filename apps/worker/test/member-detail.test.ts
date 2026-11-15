import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("public member detail matches directory projection and hides inactive members and private fields", async (t) => {
  const f = await circleFixture(t);
  const path = `/members/${f.ids.bob}`;
  const response = await f.request(path, "alice");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const detail = await response.json();
  const directory = await (await f.request("/members?q=bob", "alice")).json();
  assert.deepEqual(detail, directory.items[0]);
  assert.deepEqual(Object.keys(detail).sort(), [
    "avatar_hash",
    "bio",
    "display_name",
    "groups",
    "id",
    "role",
    "visible_share_count",
  ]);
  assert.equal((await f.request(path, "none")).status, 401);
  assert.equal((await f.request("/members/not-an-id", "alice")).status, 400);
  assert.equal(
    (await f.request(`/members/${crypto.randomUUID()}`, "alice")).status,
    404,
  );
  const key = await f.createKey("alice", ["members:read"]);
  const keyed = await f.request(path, key.token);
  assert.equal(keyed.status, 200);
  const publicData = await keyed.json();
  assert.equal(publicData.visible_share_count, null);
  assert.deepEqual(publicData.groups, []);
  const missing = await f.createKey("alice", ["sources:read"]);
  assert.equal((await f.request(path, missing.token)).status, 403);
  await f.env
    .DB!.prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.bob)
    .run();
  assert.equal((await f.request(path, "owner")).status, 404);
  assert.equal((await f.request(path, key.token)).status, 404);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  assert.equal(
    spec.paths["/api/v1/members/{id}"].get.operationId,
    "getPublicMember",
  );
});
