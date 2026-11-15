import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { digest } from "../src/services/setup.ts";
import { MachineFleetRepository } from "../src/repositories/machine-fleet.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
import { AgentPresenceRepository } from "../src/repositories/agent-presence.ts";
import { keyPolicySchema } from "@palsproxy/contracts";
test("fleet aggregates the authorized directory, deduplicates current members and preserves received byte precision", async (t) => {
  const f = await circleFixture(t),
    ids = [await sharedManagedSource(f), await sharedManagedSource(f)],
    now = Date.now();
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  for (const id of ids) {
    const node = (
      await (await f.request("/machines/" + id + "/nodes", "alice")).json()
    ).items[0];
    const hash = await digest("fleet-" + id),
      boot = crypto.randomUUID(),
      sampled_at = new Date(now).toISOString();
    await f.db
      .prepare(
        "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
      )
      .bind(crypto.randomUUID(), id, hash)
      .run();
    await seedHeartbeat(f.db,id,JSON.stringify({
          boot_id: boot,
          sequence: 1,
          applied_revision: 1,
          sampled_at,
          agent_version: "test",
          core_state: "running",
        }),sampled_at);
    await new AgentPresenceRepository(f.db).receive(
      hash,
      {
        boot_id: boot,
        sequence: 1,
        applied_revision: 1,
        sampled_at,
        coverage: "core_excludes_loopback",
        nodes: [
          {
            node_id: node.node_id,
            revision: 1,
            members: [{ member_id: f.ids.alice, active_ips: 3 }],
          },
        ],
      },
      now,
    );
    const usage = {
      batch_id: "same-id-across-servers",
      node_id: node.node_id,
      revision: 1,
      epoch: "one",
      sampled_at,
      members: [
        {
          member_id: f.ids.alice,
          upload_bytes: "9223372036854775807",
          download_bytes: "1",
        },
      ],
    };
    await new AgentUsageRepository(f.db).receive(hash, usage,new Date(now+ids.indexOf(id)*500).toISOString());
    await new AgentUsageRepository(f.db).receive(hash, usage,new Date(now+ids.indexOf(id)*500).toISOString());
  }
  await f.db.batch(
    Array.from({ length: 53 }, (_, i) =>
      f.db
        .prepare(
          "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          f.ids.alice,
          "Pending " + i,
          new Date(now).toISOString(),
        ),
    ),
  );
  await f.request("/machines", "bob", "POST", { name: "Private" });
  const repo = new MachineFleetRepository(f.db),
    summary = await repo.read(p, new Date(now + 1000));
  assert.equal(summary.servers.total, 55);
  assert.equal(summary.servers.connected, 2);
  assert.equal(summary.servers.pending, 53);
  assert.deepEqual(summary.nodes, { current: 2, paused: 0, archived: 0 });
  assert.deepEqual(summary.presence, {
    known_members: 1,
    current_servers: 2,
    unknown_servers: 53,
    coverage: "core_excludes_loopback",
  });
  assert.equal(summary.usage.month.total_bytes, "18446744073709551616");
  assert.equal(summary.usage.month.batch_count, 2);
  assert.equal(
    (await repo.read(p, new Date(now + 90001))).presence.current_servers,
    0,
  );
  assert.equal((await repo.read(p, new Date(now - 1))).servers.unknown, 2);
  const windowed=await repo.read(p,new Date(now+250));assert.equal(windowed.usage.month.batch_count,1);assert.equal(windowed.usage.month.total_bytes,'9223372036854775808');
  await f.db.prepare('UPDATE node_instances SET paused=1 WHERE machine_id=?').bind(ids[0]).run();
  assert.equal((await repo.read(p)).nodes.paused,1);assert.equal((await repo.read(p)).presence.known_members,1);
  await f.db.prepare('UPDATE node_instances SET paused=1 WHERE machine_id=?').bind(ids[1]).run();assert.equal((await repo.read(p)).presence.known_members,0);
  await f.db.prepare('UPDATE node_instances SET paused=0 WHERE machine_id IN (?,?)').bind(...ids).run();
  const response = await f.request("/machines/summary", "alice");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).servers.total, 55);
  assert.equal(
    (await (await f.request("/machines/summary", "owner")).json()).servers
      .total,
    0,
  );
  const policy = {
      ...f.policy,
      machines: { existing_ids: [ids[0]], allow_create: false },
    },
    key = await f.createKey("alice", ["machines:read"], policy);
  const kp = {
    ...p,
    kind: "key" as const,
    hash: await digest(key.token),
    scopes: ["machines:read" as const],
    policy: keyPolicySchema.parse(policy),
  };
  assert.equal((await repo.read(kp)).servers.total, 1);
  assert.equal((await repo.read(kp)).usage.month.total_bytes,'9223372036854775808');
  assert.equal((await repo.read(kp)).presence.known_members,1);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?",
    )
    .bind(kp.hash)
    .run();
  assert.equal((await repo.read(kp)).servers.total, 0);
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE token_hash=?")
    .bind(kp.hash)
    .run();
  assert.equal((await repo.read(kp)).servers.total, 0);
  await f.db
    .prepare(
      "UPDATE machines SET desired_revision=desired_revision+1 WHERE id=?",
    )
    .bind(ids[0])
    .run();
  assert.equal((await repo.read(p)).presence.current_servers, 1);
  const api = await (await f.request("/openapi.json", "alice")).json();
  assert.equal(
    api.paths["/api/v1/machines/summary"].get.operationId,
    "getMachineFleet",
  );
});
