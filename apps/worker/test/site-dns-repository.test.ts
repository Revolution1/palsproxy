import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { SiteDNSRepository } from "../src/repositories/site-dns.ts";
import { NodeConfigRepository } from "../src/repositories/node-configs.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import { seal } from "../src/crypto/secrets.ts";
import { allocateSiteDNS } from "../src/domain/site-dns.ts";
import type { Principal } from "../src/services/principal.ts";
test("site DNS claims serialize, reject changed addresses and keep archived cleanup identity", async (t) => {
  const f = await circleFixture(t),
    repo = new SiteDNSRepository(f.db);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const machine = crypto.randomUUID(),
    node = crypto.randomUUID(),
    instance = crypto.randomUUID();
  await new MachineRepository(f.db).create(p, machine, {
    name: "DNS lifecycle",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const allocation = allocateSiteDNS(
    {
      instance,
      zone_id: "a".repeat(32),
      zone_name: "example.com",
      template: "*.nodes.example.com",
    },
    node,
  );
  await new NodeConfigRepository(f.db).publish(p, {
    nodeId: node,
    machineId: machine,
    machineRevision: 1,
    previousRevision: 0,
    name: "TLS node",
    listen: "0.0.0.0",
    port: 443,
    ciphertext: await seal(
      f.env.DATA_ENCRYPTION_KEY,
      "synthetic",
      `node:${node}:1`,
    ),
    members: [p.id],
    siteDNS: allocation,
    siteDNSServer: "8.8.8.8",
  });
  const first = (await repo.pending(instance, allocation.zone_id))[0];
  assert.equal(first.state, "pending");
  assert.equal(await repo.activate(first), false);
  const pending = (await repo.pending(instance, allocation.zone_id))[0];
  await f.db
    .prepare(
      "UPDATE node_dns_expectations SET revision=revision+1 WHERE node_id=?",
    )
    .bind(node)
    .run();
  assert.equal(await repo.claim(pending, [], "authority"), false);
  const fresh = (await repo.pending(instance, allocation.zone_id))[0];
  const claims = await Promise.all([
    repo.claim(fresh, [], "authority"),
    repo.claim(fresh, [], "authority"),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await repo.authorized(fresh), true);
  await repo.finish(
    { ...fresh, revision: fresh.revision + 1 },
    "configured",
    [],
  );
  const updateCipher = await seal(
    f.env.DATA_ENCRYPTION_KEY,
    "synthetic-update",
    `node:${node}:2`,
  );
  await new NodeConfigRepository(f.db).publish(p, {
    nodeId: node,
    machineId: machine,
    machineRevision: 2,
    previousRevision: 1,
    name: "TLS node updated",
    listen: "0.0.0.0",
    port: 443,
    ciphertext: updateCipher,
    members: [p.id],
    siteDNSServer: "1.1.1.1",
  });
  const update = (await repo.pending(instance, allocation.zone_id))[0];
  assert.equal(update.operation_kind, "update");
  assert.deepEqual(update.ipv4, ["1.1.1.1"]);
  assert.notEqual(update.id, update.binding_id);
  assert.equal(await repo.claimUpdate(update, { name: allocation.name }), true);
  assert.equal(await repo.claimUpdate(update, {}), false);
  await repo.finish(
    { ...update, revision: update.revision + 1 },
    "configured",
    [],
  );
  await f.db
    .prepare("UPDATE node_instances SET archived_at=? WHERE id=?")
    .bind(new Date().toISOString(), node)
    .run();
  assert.equal(await repo.authorized(fresh), false);
  const cleanup = (
    await repo.cleanupCandidates(instance, allocation.zone_id)
  )[0];
  const cleanupId = crypto.randomUUID();
  assert.equal(
    await repo.claimCleanup(node, cleanup.revision, cleanupId),
    true,
  );
  assert.equal(
    await repo.claimCleanup(node, cleanup.revision, crypto.randomUUID()),
    false,
  );
  assert.equal(
    (await repo.cleanupCandidates(instance, allocation.zone_id))[0].cleanup_id,
    cleanupId,
  );
});

test("waiting DNS accepts a public IP and config edits preserve its pending address", async (t) => {
  const f = await circleFixture(t),
    repo = new SiteDNSRepository(f.db),
    nodes = new NodeConfigRepository(f.db);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  const machine = crypto.randomUUID(),
    node = crypto.randomUUID(),
    instance = crypto.randomUUID();
  await new MachineRepository(f.db).create(p, machine, { name: "waiting DNS" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const allocation = allocateSiteDNS(
    {
      instance,
      zone_id: "a".repeat(32),
      zone_name: "example.com",
      template: "*.nodes.example.com",
    },
    node,
  );
  const base = {
    nodeId: node,
    machineId: machine,
    name: "TLS node",
    listen: "0.0.0.0",
    port: 443,
    members: [p.id],
  };
  const publish = async (previous: number, extra = {}) =>
    nodes.publish(p, {
      ...base,
      machineRevision: previous + 1,
      previousRevision: previous,
      ciphertext: await seal(
        f.env.DATA_ENCRYPTION_KEY,
        "synthetic",
        `node:${node}:${previous + 1}`,
      ),
      ...extra,
    });
  await publish(0, { siteDNS: allocation, siteDNSServer: "192.168.1.1" });
  assert.equal((await repo.pending(instance, allocation.zone_id)).length, 0);
  await publish(1, { siteDNSServer: "8.8.8.8" });
  const before = (await repo.pending(instance, allocation.zone_id))[0];
  assert.equal(before.operation_kind, "create");
  assert.equal(before.id, allocation.binding);
  await publish(2);
  assert.equal(await repo.claim(before, [], "authority"), false);
  const current = (await repo.pending(instance, allocation.zone_id))[0];
  assert.deepEqual(current.ipv4, ["8.8.8.8"]);
  assert.equal(await repo.claim(current, [], "authority"), true);
});
