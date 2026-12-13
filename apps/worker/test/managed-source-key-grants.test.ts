import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("all current owner keys access managed sources; revocation prevents partial node creation", async (t) => {
  const f = await circleFixture(t);
  let port = 45000;
  const settings = () => ({
    name: "Managed SS",
    settings: {
      protocol: "shadowsocks",
      cipher: "aes-256-gcm",
      listen: "0.0.0.0",
      port: port++,
      server: "node.example.invalid",
      server_port: 443,
    },
  });
  async function createMachine(token: string) {
    const response = await f.request(
      "/machines",
      token,
      "POST",
      { name: "Managed machine" },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    assert.equal(response.status, 201);
    const m = await response.json();
    await f.db
      .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
      .bind(m.id)
      .run();
    return m;
  }
  async function addNode(machineId: string, token: string, revision = 1) {
    return f.request(
      "/machines/" + machineId + "/nodes",
      token,
      "POST",
      settings(),
      {
        "If-Match": JSON.stringify(String(revision)),
        "Idempotency-Key": crypto.randomUUID(),
      },
    );
  }
  const key = await f.createKey("alice");
  const created = await createMachine(key.token);
  assert.equal((await addNode(created.id, key.token)).status, 201);
  assert.equal((await f.request("/sources/" + created.id, key.token)).status, 200);
  const otherKey = await f.createKey("alice");
  assert.equal((await f.request("/sources/" + created.id, otherKey.token)).status, 200);
  const outsider = await f.createKey("bob");
  assert.equal((await f.request("/sources/" + created.id, outsider.token)).status, 404);
  assert.equal((await addNode(created.id, outsider.token, 2)).status, 409);
  // Keys issued after source creation have the owner's same current authority.
  const existing = await createMachine("alice");
  assert.equal((await addNode(existing.id, "alice")).status, 201);
  const later = await f.createKey("alice");
  assert.equal((await addNode(existing.id, later.token, 2)).status, 201);
  assert.equal((await f.request("/sources/" + existing.id, later.token)).status, 200);
  // Revocation must prevent both the first node and its automatic source.
  const revoked = await f.createKey("alice");
  const m = await createMachine(revoked.token);
  assert.equal((await f.request("/api-keys/" + revoked.key.id + "/revoke", "alice", "POST", {})).status, 200);
  assert.equal((await addNode(m.id, revoked.token)).status, 401);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM sources WHERE id=?")
      .bind(m.id)
      .first<{ n: number }>())!.n,
    0,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_instances WHERE machine_id=?")
      .bind(m.id)
      .first<{ n: number }>())!.n,
    0,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT desired_revision FROM machines WHERE id=?")
      .bind(m.id)
      .first<{ desired_revision: number }>())!.desired_revision,
    0,
  );
});
