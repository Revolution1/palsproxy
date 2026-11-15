import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import { machineSchema, keyPolicySchema } from "@palsproxy/contracts";
import type { Principal } from "../src/services/principal.ts";
test("machine inventory counts current/paused/archived nodes and rechecks cached key grants", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f);
  const nodes = async () =>
    await (await f.request(`/machines/${id}/nodes`, "alice")).json();
  let snapshot = await nodes();
  const first = snapshot.items[0];
  const second = await f.request(
    `/machines/${id}/nodes`,
    "alice",
    "POST",
    { name: "Archive me", settings: { ...first.settings, port: 9443 } },
    { "If-Match": `"${snapshot.machine_revision}"` },
  );
  assert.equal(second.status, 201);
  const secondId = (await second.json()).node_id;
  snapshot = await nodes();
  assert.equal(
    (
      await f.request(
        `/machines/${id}/nodes/${first.node_id}/state`,
        "alice",
        "PUT",
        { node_revision: first.revision, paused: true },
        { "If-Match": `"${snapshot.machine_revision}"` },
      )
    ).status,
    200,
  );
  snapshot = await nodes();
  assert.equal(
    (
      await f.request(
        `/machines/${id}/nodes/${secondId}/archive`,
        "alice",
        "POST",
        { node_revision: 1 },
        { "If-Match": `"${snapshot.machine_revision}"` },
      )
    ).status,
    200,
  );
  const item = await (await f.request("/machines/" + id, "alice")).json();
  assert.deepEqual(item.node_counts, { current: 1, paused: 1, archived: 1 });
  const list = await (await f.request("/machines", "alice")).json();
  assert.deepEqual(
    list.items.find((m: any) => m.id === id).node_counts,
    item.node_counts,
  );
  for (const who of ["bob", "owner"])
    assert.equal(
      (await (await f.request("/machines", who)).json()).items.some(
        (m: any) => m.id === id,
      ),
      false,
    );
  const policy = {
      ...f.policy,
      machines: { existing_ids: [id], allow_create: false },
    },
    key = await f.createKey("alice", ["machines:read"], policy);
  const principal: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    created_at: 100,
    scopes: ["machines:read"],
    policy: keyPolicySchema.parse(policy),
  };
  const repo = new MachineRepository(f.db);
  assert.equal((await repo.list(principal)).length, 1);
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE token_hash=?")
    .bind(principal.hash)
    .run();
  assert.deepEqual(await repo.list(principal), []);
  await f.db
    .prepare(
      "UPDATE api_keys SET scopes='[\"machines:read\"]',resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(principal.hash)
    .run();
  assert.deepEqual(await repo.list(principal), []);
  const { node_counts, ...legacy } = item;
  assert.equal(machineSchema.parse(legacy).node_counts, null);
  const created = await (
    await f.request("/machines", "alice", "POST", { name: "Empty" })
  ).json();
  assert.deepEqual(created.node_counts, { current: 0, paused: 0, archived: 0 });
});
