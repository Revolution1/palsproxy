import { seedHeartbeat } from "./fixtures/observation.ts";
import { SourceUsageRepository } from "../src/repositories/source-usage.ts";
import { ManagedSourceReader } from "../src/services/managed-source-reader.ts";
import { readFile } from "node:fs/promises";
import {
  migrationStatements,
  beforeSourceLifecycle,
} from "./fixtures/migration-statements.ts";
import { keyPolicySchema } from "@palsproxy/contracts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { ManagedSourceRepository } from "../src/repositories/managed-sources.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("managed bindings enforce ownership and intersect source visibility with current node grants", async (t) => {
  const f = await circleFixture(t),
    repo = new ManagedSourceRepository(f.db);
  const actor = async (name: string): Promise<Principal> => ({
    id: f.ids[name],
    role: name === "owner" ? "owner" : "member",
    kind: "session",
    hash: await digest(f.cookies[name].split("=")[1]),
    created_at: 100,
  });
  const alice = await actor("alice"),
    bob = await actor("bob"),
    owner = await actor("owner"),
    machine = crypto.randomUUID();
  await new MachineRepository(f.db).create(alice, machine, { name: "machine" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine)
    .run();
  const settings = {
    protocol: "trojan",
    listen: "127.0.0.1",
    port: 8443,
    server: "node.example.invalid",
    server_port: 443,
    server_name: "node.example.invalid",
    certificate_ref: "main",
  };
  const node = await new NodeConfigService(f.env, alice).create(machine, 1, {
    name: "node",
    settings,
    member_ids: [alice.id, bob.id],
  });
  const source = crypto.randomUUID(),
    snapshot = crypto.randomUUID();
  await f.db
    .prepare(
      'INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES(?,?,\'managed\',\'managed\',\'private\',?, \'{"monthly_cost":null,"currency":"CNY","monthly_traffic_gb":null,"notes":""}\',?,?)',
    )
    .bind(
      source,
      alice.id,
      JSON.stringify({
        visibility: "private",
        groups: [],
        excluded_member_ids: [],
      }),
      snapshot,
      new Date().toISOString(),
    )
    .run();
  // Simulate the pre-0023 upgrade state: no binding table or its new triggers.
  await f.db.prepare("DROP TABLE source_managed_nodes").run();
  const restoreGovernance=await beforeSourceLifecycle(f.db);
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0022_managed_sources.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(migration).map((sql) => f.db.prepare(sql)),
  );
  const lifecycle = await readFile(
    new URL(
      "../../../packages/database/migrations/0038_source_lifecycle.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(lifecycle).map((sql) => f.db.prepare(sql)),
  );
  const bindings = await readFile(
    new URL(
      "../../../packages/database/migrations/0023_managed_bindings.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(bindings))
    await f.db.prepare(sql).run();
  await restoreGovernance();
  await f.db
    .prepare("INSERT INTO source_managed_nodes(source_id,node_id) VALUES(?,?)")
    .bind(source, node.node_id)
    .run();
  assert.equal((await repo.managedSnapshot(alice, source)).nodes.length, 1);
  await assert.rejects(() => repo.managedSnapshot(bob, source), {
    code: "not_found",
  });
  await f.db
    .prepare(
      "UPDATE sources SET visibility='circle',sharing=?,revision=revision+1 WHERE id=?",
    )
    .bind(
      JSON.stringify({
        visibility: "circle",
        groups: [],
        excluded_member_ids: [],
      }),
      source,
    )
    .run();
  assert.equal((await repo.managedSnapshot(bob, source)).nodes.length, 1);
  const a = await new ManagedSourceReader(f.env, alice).prepare(source),
    b = await new ManagedSourceReader(f.env, bob).prepare(source);
  assert.notEqual(a.nodes[0].node.password, b.nodes[0].node.password);
  assert.equal(
    JSON.stringify(a.nodes).includes(b.nodes[0].node.password),
    false,
  );
  await assert.rejects(() => repo.assertCurrent(alice, a.guard), {
    code: "managed_source_changed",
  });
  const now = Math.floor(Date.now() / 1000) * 1000;
  const heartbeat = async (state:string,revision:number,received=now)=>{
    // Each independent guard scenario uses a fresh machine boot; receive clocks
    // in production never go backwards. Fixture ordering stays monotonic.
    const previous=await f.db.prepare("SELECT last_received_at FROM machine_runtime WHERE id=?").bind(machine).first<string>("last_received_at");
    if(previous && Date.parse(previous)>received) {
      await f.db.prepare("UPDATE machines SET enrollment_state='revoked' WHERE id=?").bind(machine).run();
      await f.db.prepare("DELETE FROM machine_heartbeat_journal WHERE machine_id=?").bind(machine).run();
      await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
    }
    await seedHeartbeat(f.db,machine,{boot_id:crypto.randomUUID(),sequence:1,sampled_at:new Date(received).toISOString(),agent_version:"test",core_state:state,applied_revision:revision},new Date(received).toISOString());
  };
  await heartbeat("running", 1);
  await repo.assertCurrent(alice, a.guard, now);
  await repo.assertCurrent(bob, b.guard, now);
  for (const [state, revision, received] of [
    ["stopped", 1, now],
    ["running", 0, now],
    ["running", 2, now],
    ["running", 1, now - 90001],
    ["running", 1, now + 1],
  ] as const) {
    await heartbeat(state, revision, received);
    await assert.rejects(() => repo.assertCurrent(alice, a.guard, now), {
      code: "managed_source_changed",
    });
  }
  await heartbeat("running", 1);

  // Final authorization and recipient counters commit together, without an upstream IP budget.
  const usage = new SourceUsageRepository(f.db),
    admission = { revision: 0, groups: [] };
  const selected = [{ id: source, revision: a.guard.source_revision }];
  await usage.recordDistribution(alice, selected, admission, now / 1000, [
    a.guard,
  ]);
  const count = async () =>
    Number(
      (
        await f.db
          .prepare(
            "SELECT distribution_count FROM source_usage_summaries WHERE source_id=? AND member_id=?",
          )
          .bind(source, alice.id)
          .first<{ distribution_count: number }>()
      )?.distribution_count ?? 0,
    );
  assert.equal(await count(), 1);
  await assert.rejects(
    () => usage.recordDistribution(alice, selected, admission, now / 1000),
    { code: "invalid_input" },
  );
  await assert.rejects(
    () =>
      usage.recordDistribution(alice, selected, admission, now / 1000, [
        a.guard,
        a.guard,
      ]),
    { code: "invalid_input" },
  );
  const second = crypto.randomUUID();
  await f.db
    .prepare(
      "INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) SELECT ?,owner_id,'second managed',kind,visibility,sharing,record,?,created_at FROM sources WHERE id=?",
    )
    .bind(second, crypto.randomUUID(), source)
    .run();
  await f.db
    .prepare("INSERT INTO source_managed_nodes(source_id,node_id) VALUES(?,?)")
    .bind(second, node.node_id)
    .run();
  const secondGuard = (
    await new ManagedSourceReader(f.env, alice).prepare(second)
  ).guard;
  await f.db
    .prepare(
      "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
    )
    .bind(second)
    .run();
  await assert.rejects(
    () =>
      usage.recordDistribution(
        alice,
        [...selected, { id: second, revision: secondGuard.source_revision }],
        admission,
        now / 1000,
        [a.guard, secondGuard],
      ),
    { code: "revision_conflict" },
  );
  assert.equal(await count(), 1); // First counter increment rolls back when the second guard fails.
  assert.equal(
    await f.db
      .prepare("SELECT 1 FROM source_usage_summaries WHERE source_id=?")
      .bind(second)
      .first(),
    null,
  );
  await heartbeat("stopped", 1);
  await assert.rejects(
    () =>
      usage.recordDistribution(alice, selected, admission, now / 1000, [
        a.guard,
      ]),
    { code: "revision_conflict" },
  );
  assert.equal(await count(), 1);
  await heartbeat("running", 1);
  const manualResponse = await f.request("/sources", "alice", "POST", {
    name: "mixed",
    kind: "manual",
    nodes: [
      {
        name: "test",
        protocol: "ss",
        server: "example.invalid",
        port: 443,
        cipher: "aes-128-gcm",
        password: "synthetic-mixed-test",
      },
    ],
  });
  assert.equal(manualResponse.status, 201);
  const manual = await manualResponse.json();
  const group = await usage.group(manual.id),
    graph = await usage.accountGraph([group!.id]);
  const mixedAdmission = {
    revision: graph.revision,
    groups: graph.accounts.get(group!.id)!,
  };
  const mixed = [...selected, { id: manual.id, revision: manual.revision }];
  await usage.recordDistribution(alice, mixed, mixedAdmission, now / 1000, [
    a.guard,
  ]);
  assert.equal(await count(), 2);
  await assert.rejects(
    () => usage.recordDistribution(alice, mixed, mixedAdmission, now / 1000),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    () =>
      usage.recordDistribution(
        alice,
        [...selected, { id: manual.id, revision: manual.revision + 1 }],
        mixedAdmission,
        now / 1000,
        [a.guard],
      ),
    { code: "revision_conflict" },
  );
  assert.equal(await count(), 2);
  assert.equal(
    (await f.db
      .prepare(
        "SELECT distribution_count FROM source_usage_summaries WHERE source_id=?",
      )
      .bind(manual.id)
      .first<{ distribution_count: number }>())!.distribution_count,
    1,
  );
  assert.equal((await repo.managedSnapshot(owner, source)).nodes.length, 0); // role is not a grant
  await new NodeConfigService(f.env, alice).update(machine, node.node_id, 2, {
    name: "node",
    settings,
    member_ids: [alice.id],
    node_revision: 1,
  });
  assert.equal((await repo.managedSnapshot(bob, source)).nodes.length, 0);
  await assert.rejects(() => repo.assertCurrent(alice, a.guard), {
    code: "managed_source_changed",
  });
  await assert.rejects(() => repo.assertCurrent(bob, b.guard), {
    code: "managed_source_changed",
  });
  assert.equal(
    (await repo.managedSnapshot(alice, source)).nodes[0].revision,
    2,
  );
  await f.db
    .prepare("UPDATE sources SET sharing=?,revision=revision+1 WHERE id=?")
    .bind(
      JSON.stringify({
        visibility: "circle",
        groups: [],
        excluded_member_ids: [bob.id],
      }),
      source,
    )
    .run();
  await assert.rejects(() => repo.managedSnapshot(bob, source), {
    code: "not_found",
  });
  const foreign = crypto.randomUUID();
  await new MachineRepository(f.db).create(bob, foreign, { name: "foreign" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(foreign)
    .run();
  const foreignNode = await new NodeConfigService(f.env, bob).create(
    foreign,
    1,
    { name: "foreign", settings, member_ids: [bob.id] },
  );
  await assert.rejects(() =>
    f.db
      .prepare(
        "INSERT INTO source_managed_nodes(source_id,node_id) VALUES(?,?)",
      )
      .bind(source, foreignNode.node_id)
      .run(),
  );
  const policy = keyPolicySchema.parse({
    ...f.policy,
    sources: { existing_ids: [source], allow_create: false },
  });
  const key = await f.createKey("alice", ["sources:read"], policy);
  const kp: Principal = {
    ...alice,
    kind: "key",
    hash: await digest(key.token),
    policy,
  };
  assert.equal((await repo.managedSnapshot(kp, source)).nodes.length, 1);
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE token_hash=?")
    .bind(kp.hash)
    .run();
  await assert.rejects(() => repo.managedSnapshot(kp, source), {
    code: "not_found",
  });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='revoked' WHERE id=?")
    .bind(machine)
    .run();
  assert.equal((await repo.managedSnapshot(alice, source)).nodes.length, 0);
  // Public metadata now exposes safe managed summaries, never credentials.
  assert.equal((await f.request("/sources/" + source, "alice")).status, 200);
});
