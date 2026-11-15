import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { seal } from "../src/crypto/secrets.ts";

test("archived node details are owner scoped, read only and archived inventory paginates before decrypting", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f);
  const active = await (
      await f.request(`/machines/${id}/nodes`, "alice")
    ).json(),
    node = active.items[0];
  assert.equal(
    (
      await f.request(
        `/machines/${id}/nodes/${node.node_id}/archive`,
        "alice",
        "POST",
        { node_revision: node.revision },
        { "If-Match": `"${active.machine_revision}"` },
      )
    ).status,
    200,
  );
  const path = `/machines/${id}/nodes/${node.node_id}`;
  const detail = await (await f.request(path, "alice")).json();
  assert(detail.node.archived_at);
  assert.equal(detail.node.node_id, node.node_id);
  assert.equal(JSON.stringify(detail).includes("password"), false);
  assert.equal(
    (await (await f.request(`/machines/${id}/nodes`, "alice")).json()).items
      .length,
    0,
  );
  for (const who of ["bob", "owner"])
    assert.equal((await f.request(path, who)).status, 404);
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [id], allow_create: false },
  });
  assert.equal((await f.request(path, key.token)).status, 200);
  const outside = await f.createKey("alice", ["machines:read"]);
  assert.equal((await f.request(path, outside.token)).status, 404);
  for (const operation of ["state", "archive"])
    assert.equal(
      (
        await f.request(
          path + "/" + operation,
          "alice",
          operation === "state" ? "PUT" : "POST",
          {
            node_revision: node.revision,
            ...(operation === "state" ? { paused: false } : {}),
          },
          { "If-Match": `"${detail.machine_revision}"` },
        )
      ).status,
      409,
    );
  // Seed enough valid immutable archived records to cross the 100-item inventory page.
  for (let i = 0; i < 100; i++) {
    const nid = crypto.randomUUID(),
      now = new Date().toISOString();
    const ciphertext = await seal(
      f.env.DATA_ENCRYPTION_KEY,
      JSON.stringify({
        node_id: nid,
        machine_id: id,
        revision: 1,
        settings: node.settings,
        members: [],
      }),
      `node:${nid}:1`,
    );
    await f.db.batch([
      f.db
        .prepare(
          "INSERT INTO node_instances(id,machine_id,name,protocol,created_at,archived_at) VALUES(?,?,?,'trojan',?,?)",
        )
        .bind(nid, id, "Archived " + i, now, now),
      f.db
        .prepare(
          "INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(?,?,1,?,?)",
        )
        .bind(nid, id, ciphertext, now),
      f.db
        .prepare(
          "UPDATE node_config_versions SET sealed=1 WHERE node_id=? AND revision=1",
        )
        .bind(nid),
    ]);
  }
  const first = await (
    await f.request(`/machines/${id}/nodes?status=archived`, "alice")
  ).json();
  assert.equal(first.items.length, 100);
  assert(first.next_cursor);
  const second = await (
    await f.request(
      `/machines/${id}/nodes?status=archived&cursor=${first.next_cursor}`,
      "alice",
    )
  ).json();
  assert.equal(second.items.length, 1);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((n) => n.node_id)).size,
    101,
  );
  assert.equal(
    (await f.request(`/machines/${id}/nodes?status=bogus`, "alice")).status,
    400,
  );
  const api = await (await f.request("/openapi.json")).json();
  assert.equal(
    api.paths["/api/v1/machines/{id}/nodes/{nodeId}"].get.operationId,
    "getNode",
  );
});
