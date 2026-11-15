import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("only newly created managed sources join an opted-in creating key atomically", async (t) => {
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
      { name: "Scoped machine" },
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
  for (const scenario of [
    { write: true, create: true, readable: true },
    { write: false, create: true, readable: false },
    { write: true, create: false, readable: false },
  ]) {
    const key = await f.createKey(
      "alice",
      [
        "machines:read",
        "machines:write",
        "sources:read",
        ...(scenario.write ? ["sources:write" as const] : []),
      ],
      {
        ...f.policy,
        machines: { existing_ids: [], allow_create: true },
        sources: { existing_ids: [], allow_create: scenario.create },
      },
    );
    const m = await createMachine(key.token);
    assert.equal((await addNode(m.id, key.token)).status, 201);
    assert.equal(
      (await f.request("/sources/" + m.id, key.token)).status,
      scenario.readable ? 200 : 403,
    );
  }
  // Adding nodes to a machine with an existing source must not grant that source.
  const existing = await createMachine("alice");
  assert.equal((await addNode(existing.id, "alice")).status, 201);
  const later = await f.createKey(
    "alice",
    ["machines:write", "sources:read", "sources:write"],
    {
      ...f.policy,
      machines: { existing_ids: [existing.id], allow_create: false },
      sources: { existing_ids: [], allow_create: true },
    },
  );
  assert.equal((await addNode(existing.id, later.token, 2)).status, 201);
  assert.equal(
    (await f.request("/sources/" + existing.id, later.token)).status,
    403,
  );
  // A full source grant list must roll back the first node/source together.
  const full = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "sources:read", "sources:write"],
    {
      ...f.policy,
      machines: { existing_ids: [], allow_create: true },
      sources: {
        existing_ids: Array.from({ length: 100 }, () => crypto.randomUUID()),
        allow_create: true,
      },
    },
  );
  const m = await createMachine(full.token);
  assert.equal((await addNode(m.id, full.token)).status, 409);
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
