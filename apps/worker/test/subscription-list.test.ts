import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { subscriptionsResponseSchema } from "@palsproxy/contracts";

test("subscription filtering and totals apply before pagination and respect current Key grants", async (t) => {
  const f = await circleFixture(t);
  const now = new Date().toISOString();
  const ids = Array.from({length: 61}, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);
  await f.db.batch(ids.map((id, n) => f.db.prepare("INSERT INTO subscriptions(id,owner_id,name,inputs,target,status,revision,token_hash,sealed_token,created_at,updated_at) VALUES(?,?,?,'[]','clash-meta',?,1,?,'synthetic',?,?)").bind(id, n === 60 ? f.ids.bob : f.ids.alice, n === 59 ? "Travel 100%_" : "Daily " + n, n % 2 ? "paused" : "active", id, now, now)));
  const read = async (query = "", who = "alice") => {
    const response = await f.request("/subscriptions" + query, who);
    assert.equal(response.status, 200);
    return subscriptionsResponseSchema.parse(await response.json());
  };
  const first = await read();
  assert.equal(first.items.length, 50);
  assert.equal(first.total, 60);
  const second = await read("?cursor=" + first.next_cursor);
  assert.equal(second.items.length, 10);
  assert.equal(second.total, 60);
  assert.equal(second.next_cursor, null);
  assert.equal((await read("?q=TRAVEL")).items[0].id, ids[59]);
  assert.equal((await read("?q=" + encodeURIComponent("100%_"))).total, 1);
  assert.equal((await read("?q=" + encodeURIComponent("%"))).total, 1);
  assert.equal((await read("?status=paused&target=clash-meta")).total, 30);
  assert.equal((await read("?q=Travel&status=active")).total, 0);
  assert.equal((await read("?cursor=" + ids[60])).total, 60);
  assert.equal((await read("", "bob")).total, 1);
  assert.equal((await read("", "owner")).total, 0);
  assert.equal((await read("?target=surge")).total, 0);
  const key = await f.createKey("alice", ["subscriptions:read"], {...f.policy, subscriptions: {existing_ids: [ids[0], ids[59]], allow_create: false}});
  assert.equal((await read("", key.token)).total, 2);
  assert.equal((await read("?status=paused", key.token)).total, 1);
  await f.db.prepare("UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?").bind(key.key.id).run();
  assert.equal((await read("", key.token)).total, 0);
  for (const query of ["?status=invalid", "?target=unsupported-client", "?q=" + "a".repeat(81), "?unknown=true", "?cursor=invalid"])
    assert.equal((await f.request("/subscriptions" + query, "alice")).status, 400);
  const text = JSON.stringify(first);
  for (const field of ["sealed_token", "token_hash", "owner_id", "inputs"]) assert.equal(text.includes('"' + field + '"'), false);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const names = spec.paths["/api/v1/subscriptions"].get.parameters.map((p: any) => p.name);
  for (const name of ["q", "status", "target", "cursor"]) assert.ok(names.includes(name));
});
