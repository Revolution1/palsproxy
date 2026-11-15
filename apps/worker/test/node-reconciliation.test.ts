import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigRepository } from "../src/repositories/node-configs.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("sharing reconciliation publishes independent identities, retains passwords, and rejects stale audience writes", async (t) => {
  const f = await circleFixture(t),
    machine = crypto.randomUUID();
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, machine, { name: "server" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const service = new NodeConfigService(f.env, p),
    settings = {
      protocol: "trojan",
      listen: "127.0.0.1",
      port: 8443,
      server: "example.invalid",
      server_port: 443,
      server_name: "example.invalid",
      certificate_ref: "main",
    };
  const node = await service.create(machine, 1, {
    name: "node",
    settings,
    member_ids: [p.id],
  });
  const token = "pm_" + "b".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine, await digest(token))
    .run();
  const read = () => new AgentConfigService(f.env).read("Bearer " + token);
  const original = await read(),
    alicePassword = original.nodes[0].members[0].password;
  const share = async (excluded: string[]) =>
    f.db
      .prepare("UPDATE sources SET visibility='circle',sharing=? WHERE id=?")
      .bind(
        JSON.stringify({
          visibility: "circle",
          groups: [],
          excluded_member_ids: excluded,
        }),
        machine,
      )
      .run();
  await share([f.ids.owner]);
  const updated = await service.reconcileMembers(machine, node.node_id, 2);
  assert.equal(updated.revision, 2);
  const shared = await read(),
    members = shared.nodes[0].members;
  assert.equal(
    members.find((m) => m.member_id === p.id)!.password,
    alicePassword,
  );
  const bobPassword = members.find((m) => m.member_id === f.ids.bob)!.password;
  assert.notEqual(bobPassword, alicePassword);
  assert.equal(
    members.some((m) => m.member_id === f.ids.owner),
    false,
  );
  assert.equal(shared.revision, 2);
  const saved = await f.db
    .prepare(
      "SELECT config_ciphertext FROM node_config_versions WHERE node_id=? AND revision=2",
    )
    .bind(node.node_id)
    .first<{ config_ciphertext: string }>();
  await share([f.ids.owner, f.ids.bob]);
  // A stale set cannot be committed even with valid machine/node CAS values.
  await assert.rejects(
    () =>
      new NodeConfigRepository(f.db).publish(
        p,
        {
          nodeId: node.node_id,
          machineId: machine,
          machineRevision: 3,
          previousRevision: 2,
          name: "node",
          listen: settings.listen,
          port: settings.port,
          ciphertext: saved!.config_ciphertext,
          members: members.map((m) => m.member_id),
        },
        true,
      ),
    { code: "revision_conflict" },
  );
  assert.equal(
    await f.db
      .prepare("SELECT revision FROM machines WHERE id=?")
      .bind(machine)
      .first("revision"),
    3,
  );
  await service.reconcileMembers(machine, node.node_id, 3);
  assert.equal(
    (await read()).nodes[0].members.some((m) => m.member_id === f.ids.bob),
    false,
  );
  await share([f.ids.owner]);
  await service.reconcileMembers(machine, node.node_id, 4);
  const restored = (await read()).nodes[0].members;
  assert.notEqual(
    restored.find((m) => m.member_id === f.ids.bob)!.password,
    bobPassword,
  );
  assert.equal(
    restored.find((m) => m.member_id === p.id)!.password,
    alicePassword,
  );
  const readKey = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [machine], allow_create: false },
  });
  await assert.rejects(
    async () =>
      new NodeConfigService(f.env, {
        ...p,
        kind: "key",
        hash: await digest(readKey.token),
      }).reconcileMembers(machine, node.node_id, 5),
    { code: "not_found" },
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) AS n FROM node_config_versions WHERE node_id=?")
      .bind(node.node_id)
      .first("n"),
    4,
  );
});
