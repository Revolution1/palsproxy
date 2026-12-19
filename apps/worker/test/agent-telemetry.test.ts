import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixtures/certificate-task.ts";
test("combined Trojan telemetry binds observations, stores a single receipt and rejects revoked credentials", async (t) => {
  const x = await fixture(t),
    f = x.f,
    auth = { Authorization: "Bearer " + x.token };
  const config = await (
    await f.request("/agent/configuration", "unknown", "GET", undefined, auth)
  ).json();
  const heartbeat = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    sampled_at: new Date().toISOString(),
    agent_version: "test",
    applied_revision: config.revision,
    core_state: "running",
  };
  const presence = {
    boot_id: heartbeat.boot_id,
    sequence: 1,
    applied_revision: heartbeat.applied_revision,
    sampled_at: heartbeat.sampled_at,
    coverage: "core_excludes_loopback",
    nodes: config.nodes.map((n: any) => ({
      node_id: n.node_id,
      revision: n.revision,
      members: Object.keys(n.access_owners).map(member_id => ({
        member_id,
        active_ips: 0,
      })),
    })),
  };
  const send = (body: unknown) =>
    f.request("/agent/telemetry", "unknown", "POST", body, auth);
  assert.equal(
    (await send({ heartbeat, presence: { ...presence, sequence: 2 } })).status,
    400,
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM machine_heartbeat_journal")
      .first("n"),
    0,
  );
  // Semantic presence failure must roll back heartbeat and boot creation too.
  assert.equal((await send({heartbeat,presence:{...presence,nodes:[]}})).status,409);
  assert.equal(await f.db.prepare("SELECT count(*) n FROM machine_heartbeat_journal").first("n"),0);
  assert.equal(await f.db.prepare("SELECT count(*) n FROM machine_heartbeat_boots").first("n"),0);
  const response = await send({ heartbeat, presence });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { accepted: true });
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) n FROM machine_presence_runtime").first("n"),
    1,
  );
  assert.deepEqual(await (await send({ heartbeat, presence })).json(), {
    accepted: false,
  });
  await f.db
    .prepare("UPDATE machine_credentials SET revoked_at=100 WHERE token_hash=?")
    .bind(x.hash)
    .run();
  assert.equal(
    (
      await send({
        heartbeat: { ...heartbeat, sequence: 2 },
        presence: { ...presence, sequence: 2 },
      })
    ).status,
    401,
  );
  const spec = await (await f.request("/openapi.json")).json();
  assert.equal(
    spec.paths["/api/v1/agent/telemetry"].post.operationId,
    "reportAgentTelemetry",
  );
});
