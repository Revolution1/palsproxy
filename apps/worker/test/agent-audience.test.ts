import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { AgentAudienceRepository } from "../src/repositories/agent-audience.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("Agent pulls reconcile source-managed identities once per change without granting machine operations", async (t) => {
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
  const a = await service.create(machine, 1, {
      name: "a",
      settings,
      member_ids: [p.id],
    }),
    b = await service.create(machine, 2, {
      name: "b",
      settings: { ...settings, port: 8444 },
      member_ids: [p.id],
    });
  await service.reconcileMembers(machine, a.node_id, 3);
  await service.reconcileMembers(machine, b.node_id, 4);
  const token = "pm_" + "c".repeat(64),
    hash = await digest(token);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), machine, hash)
    .run();
  const read = () => new AgentConfigService(f.env).read("Bearer " + token);
  const before = await read();
  const share = async (excluded: string[]) =>
    f.db
      .prepare(
        "UPDATE sources SET visibility='circle',sharing=?,revision=revision+1 WHERE id=?",
      )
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
  const attempts = await Promise.allSettled([read(), read()]);
  assert(attempts.some((r) => r.status === "fulfilled"));
  for (const result of attempts)
    if (result.status === "rejected")
      assert.equal(result.reason.code, "revision_conflict");
  const shared = await read();
  assert.equal(shared.revision, before.revision + 1); // both nodes publish atomically in a single machine revision
  assert.equal((await read()).revision, shared.revision);
  for (const node of shared.nodes) {
    assert(node.members.some((m) => m.member_id === f.ids.bob));
    assert.equal(
      node.members.find((m) => m.member_id === p.id)!.password,
      before.nodes.find((n) => n.node_id === node.node_id)!.members[0].password,
    );
  }
  const bobPassword = shared.nodes[0].members.find(
    (m) => m.member_id === f.ids.bob,
  )!.password;
  await share([f.ids.owner, f.ids.bob]);
  const removed = await read();
  assert(
    removed.nodes.every(
      (n) => !n.members.some((m) => m.member_id === f.ids.bob),
    ),
  );
  await share([f.ids.owner]);
  const restored = await read();
  assert.notEqual(
    restored.nodes[0].members.find((m) => m.member_id === f.ids.bob)!.password,
    bobPassword,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE action='agent.node_members_reconciled'",
      )
      .first("n"),
    6,
  );
  const correlated = await f.db
    .prepare(
      "SELECT COUNT(*) AS n FROM audit_events a JOIN node_config_versions v ON v.node_id=a.resource_id AND v.revision=a.resource_revision AND v.sealed=1 WHERE a.action='agent.node_members_reconciled'",
    )
    .first("n");
  assert.equal(correlated, 6);
  await f.db
    .prepare("UPDATE machine_credentials SET revoked_at=100 WHERE token_hash=?")
    .bind(hash)
    .run();
  await assert.rejects(read, { code: "authentication_required" });
  await assert.rejects(
    () => new AgentAudienceRepository(f.db).assertCurrent(hash, machine, 8, []),
    { code: "revision_conflict" },
  );
});
