import { seal, unseal } from "../src/crypto/secrets.ts";
import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { certificateRenewalAt } from "../src/domain/certificate-renewal.ts";
import { issued } from "./fixtures/issued-certificate.ts";
import { CertificateWorkflowRunner } from "../src/services/certificate-workflow-runner.ts";
import { AgentIssuedCertificatesRepository } from "../src/repositories/agent-issued-certificates.ts";
import { AgentPresenceRepository } from "../src/repositories/agent-presence.ts";
async function ready(t: Parameters<typeof issued>[0], deploy: boolean) {
  const x = await issued(t),
    runner = new CertificateWorkflowRunner(x.env);
  await runner.repo.start(
    x.p,
    {
      ...x.input,
      machine_id: x.machine,
      node_id: x.node.node_id,
      server_name: x.node.settings.server_name,
    },
    runner.issuer.binding(),
    deploy,
    deploy,
  );
  for (let i = 0; i < 6; i++) await runner.runPending();
  const state = () =>
    x.f.db
      .prepare(
        "SELECT state,stage FROM certificate_workflows WHERE request_id=?",
      )
      .bind(x.input.request_id)
      .first();
  const wake = () =>
    x.f.db
      .prepare(
        "UPDATE certificate_workflows SET next_run_at=0 WHERE request_id=?",
      )
      .bind(x.input.request_id)
      .run();
  return { ...x, runner, state, wake };
}
async function receive(x: Awaited<ReturnType<typeof ready>>) {
  await new AgentIssuedCertificatesRepository(x.env.DB).received(
    x.hash,
    x.machine,
    x.input.request_id,
    {
      request_id: x.input.request_id,
      csr_sha256: x.certificate.csr_sha256,
      fingerprint_sha256: x.certificate.fingerprint_sha256,
    },
  );
}
for (const reconcile of [false, true])
test(`automatic deployment requires fresh loading and releases the next slot (member reconciliation: ${reconcile})`, async (t) => {
  const x = await ready(t, true);
  await x.runner.runPending();
  assert.deepEqual(await x.state(), { state: "active", stage: "delivery" });
  await receive(x);
  await x.wake();
  await x.runner.runPending();
  assert.deepEqual(await x.state(), { state: "active", stage: "loading" });
  await x.runner.runPending();
  assert.deepEqual(await x.state(), { state: "active", stage: "loading" });
  const revision = x.input.node_revision + (reconcile ? 1 : 0);
  if (reconcile) {
    const db = x.f.db;
    const id = x.node.node_id;
    const key = x.env.DATA_ENCRYPTION_KEY;
    const previous = await db.prepare("SELECT config_ciphertext FROM node_config_versions WHERE node_id=? AND revision=?")
      .bind(id, x.input.node_revision).first<string>("config_ciphertext");
    const config = JSON.parse(await unseal(key, previous!, `node:${id}:${x.input.node_revision}`));
    const ciphertext = await seal(key, JSON.stringify({ ...config, revision }), `node:${id}:${revision}`);
    await db.batch([
      db.prepare("INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(?,?,?,?,?)").bind(id, x.machine, revision, ciphertext, new Date().toISOString()),
      db.prepare("INSERT INTO node_version_members(node_id,revision,member_id) SELECT node_id,?,member_id FROM node_version_members WHERE node_id=? AND revision=?").bind(revision,id,x.input.node_revision),
      db.prepare("UPDATE node_config_versions SET sealed=1 WHERE node_id=? AND revision=?").bind(id,revision),
      db.prepare("UPDATE node_certificate_selections SET member_revision=? WHERE node_id=? AND request_id=?").bind(revision,id,x.input.request_id),
      db.prepare("UPDATE machines SET desired_revision=desired_revision+1,revision=revision+1 WHERE id=?").bind(x.machine),
    ]);
  }
  const machine = await (
    await x.f.request(`/machines/${x.machine}`, "alice")
  ).json();
  const members = await x.f.db
    .prepare(
      "SELECT member_id FROM node_version_members WHERE node_id=? AND revision=?",
    )
    .bind(x.node.node_id, revision)
    .all<{ member_id: string }>();
  const now = Date.now(),
    sampled = new Date(now).toISOString(),
    boot = crypto.randomUUID();
  const heartbeat = {
    boot_id: boot,
    sequence: 1,
    applied_revision: machine.desired_revision,
    sampled_at: sampled,
    agent_version: "workflow-test",
    core_state: "running",
  };
  await seedHeartbeat(x.f.db,x.machine,JSON.stringify(heartbeat),sampled);
  await new AgentPresenceRepository(x.env.DB).receive(
    x.hash,
    {
      boot_id: boot,
      sequence: 1,
      applied_revision: machine.desired_revision,
      sampled_at: sampled,
      coverage: "core_excludes_loopback",
      nodes: [
        {
          node_id: x.node.node_id,
          revision,
          members: members.results.map((m) => ({ ...m, active_ips: 0 })),
          certificate: {
            fingerprint_sha256: x.certificate.fingerprint_sha256,
            issued_request: {
              request_id: x.input.request_id,
              csr_sha256: x.certificate.csr_sha256,
            },
            server_name: x.certificate.server_name,
            not_before: x.certificate.not_before,
            not_after: x.certificate.not_after,
            trust_store: "local",
            reload_state: "loaded",
          },
        },
      ],
    },
    now,
  );
  await x.wake();
  await x.runner.runPending();
  assert.deepEqual(await x.state(), { state: "completed", stage: "loading" });
  assert.equal(await x.f.db.prepare("SELECT task_id FROM audit_events WHERE action='node.certificate_completed' AND resource_id=?").bind(x.input.request_id).first("task_id"),x.input.request_id);
  assert.ok(
    await x.f.db
      .prepare("SELECT completed_at FROM certificate_tasks WHERE id=?")
      .bind(x.input.request_id)
      .first("completed_at"),
  );
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT request_id FROM node_certificate_selections WHERE node_id=?",
      )
      .bind(x.node.node_id)
      .first("request_id"),
    x.input.request_id,
  );
  const policy = await x.f.db
    .prepare("SELECT state,base_request_id,next_run_at FROM certificate_renewal_policies WHERE node_id=?")
    .bind(x.node.node_id)
    .first();
  assert.deepEqual(policy, {
    state: "active",
    base_request_id: x.input.request_id,
    next_run_at: certificateRenewalAt(x.certificate.not_before, x.certificate.not_after),
  });
  const next = await x.svc.create(x.p, x.machine, x.node.node_id, {
    ...x.input,
    node_revision: revision,
    request_id: crypto.randomUUID(),
  });
  assert.equal(next.state, "awaiting_csr");
  await assert.rejects(
    x.f.db
      .prepare("UPDATE certificate_tasks SET completed_at=NULL WHERE id=?")
      .bind(x.input.request_id)
      .run(),
  );
});
test("issue-only intent waits for Agent receipt and completes without selecting a deployment", async (t) => {
  const x = await ready(t, false);
  await x.runner.runPending();
  assert.equal((await x.state())?.state, "active");
  await receive(x);
  await x.wake();
  await x.runner.runPending();
  assert.deepEqual(await x.state(), { state: "completed", stage: "delivery" });
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT COUNT(*) AS n FROM certificate_deployments WHERE request_id=?",
      )
      .bind(x.input.request_id)
      .first("n"),
    0,
  );
  assert.equal(await x.f.db.prepare("SELECT node_id FROM certificate_renewal_policies").first(), null);
});
test("completion migration preserves an existing issued task and does not release its slot", async (t) => {
  const x = await issued(t);
  await x.f.db.prepare("DROP TRIGGER certificate_automatic_renewal").run();
  await x.f.db.prepare("DROP TRIGGER certificate_task_completion").run();
  await x.f.db.prepare("DROP INDEX certificate_task_active_node").run();
  await x.f.db.prepare("DROP INDEX certificate_task_active_name").run();
  await x.f.db
    .prepare("ALTER TABLE certificate_tasks DROP COLUMN completed_at")
    .run();
  await x.f.db
    .prepare(
      "CREATE UNIQUE INDEX certificate_task_active_node ON certificate_tasks(node_id) WHERE state<>'cancelled'",
    )
    .run();
  await x.f.db
    .prepare(
      "CREATE UNIQUE INDEX certificate_task_active_name ON certificate_tasks(server_name) WHERE state<>'cancelled'",
    )
    .run();
  const before = await x.f.db
    .prepare("SELECT * FROM certificate_tasks WHERE id=?")
    .bind(x.input.request_id)
    .first();
  const { readFile } = await import("node:fs/promises");
  const { migrationStatements } =
    await import("./fixtures/migration-statements.ts");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0102_certificate_workflow_completion.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await x.f.db.prepare(statement).run();
  const after = await x.f.db
    .prepare("SELECT * FROM certificate_tasks WHERE id=?")
    .bind(x.input.request_id)
    .first();
  const { completed_at, ...preserved } = after!;
  assert.equal(completed_at, null);
  assert.deepEqual(preserved, before);
  await assert.rejects(
    x.svc.create(x.p, x.machine, x.node.node_id, {
      ...x.input,
      request_id: crypto.randomUUID(),
    }),
  );
  await assert.rejects(
    x.f.db
      .prepare(
        "UPDATE certificate_tasks SET completed_at=unixepoch() WHERE id=?",
      )
      .bind(x.input.request_id)
      .run(),
  );
});
