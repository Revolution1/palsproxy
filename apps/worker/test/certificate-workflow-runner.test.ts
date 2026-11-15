import test from "node:test";
import assert from "node:assert/strict";
import { issued } from "./fixtures/issued-certificate.ts";
import { fixture } from "./fixtures/certificate-task.ts";
import { CertificateWorkflowsRepository } from "../src/repositories/certificate-workflows.ts";
import { CertificateWorkflowRunner } from "../src/services/certificate-workflow-runner.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
const settings = {
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
  CERTIFICATE_ISSUER_ACCOUNT_URL:
    "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
};
test("persistent runner advances through confirmed original facts after restart without contacting issuer again", async (t) => {
  const x = await issued(t),
    repo = new CertificateWorkflowsRepository(x.env.DB);
  let calls = 0;
  const issuer = new CertificateIssuer(x.env, (async () => {
    calls++;
    throw new Error("unexpected external call");
  }) as typeof fetch);
  await repo.start(
    x.p,
    {
      ...x.input,
      machine_id: x.machine,
      node_id: x.node.node_id,
      server_name: x.node.settings.server_name,
    },
    issuer.binding(),
    true,
  );
  await x.f.db
    .prepare("UPDATE sessions SET revoked_at=unixepoch() WHERE member_id=?")
    .bind(x.p.id)
    .run();
  for (const expected of [
    "order",
    "dns",
    "challenge",
    "cleanup",
    "issuance",
    "delivery",
  ]) {
    const runner = new CertificateWorkflowRunner(x.env, issuer);
    await runner.runPending();
    assert.equal(
      await x.f.db
        .prepare("SELECT stage FROM certificate_workflows WHERE request_id=?")
        .bind(x.input.request_id)
        .first("stage"),
      expected,
    );
  }
  assert.equal(calls, 0);
  await new CertificateWorkflowRunner(x.env, issuer).runPending();
  assert.equal(calls, 0);
});
test("runner waits for CSR, blocks exhausted budgets and cannot advance from unconfirmed facts", async (t) => {
  const x = await fixture(t),
    env = { ...x.f.env, ...settings },
    runner = new CertificateWorkflowRunner(env),
    repo = runner.repo;
  await repo.start(
    x.p,
    {
      ...x.input,
      machine_id: x.machine,
      node_id: x.node.node_id,
      server_name: x.node.settings.server_name,
    },
    runner.issuer.binding(),
    true,
  );
  const a = (await repo.claim(x.input.request_id, runner.issuer.binding()))!;
  await assert.rejects(repo.advance(a, "order"));
  await repo.release(a, 1);
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET next_run_at=0 WHERE request_id=?",
    )
    .bind(x.input.request_id)
    .run();
  await Promise.all([runner.runPending(), runner.runPending()]);
  const row = await x.f.db
    .prepare(
      "SELECT stage,lease_token,next_run_at FROM certificate_workflows WHERE request_id=?",
    )
    .bind(x.input.request_id)
    .first();
  assert.equal(row?.stage, "preparing");
  assert.equal(row?.lease_token, null);
  assert.ok(Number(row?.next_run_at) > Date.now() / 1000);
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET next_run_at=0,attempts=12 WHERE request_id=?",
    )
    .bind(x.input.request_id)
    .run();
  await runner.runPending();
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT last_error FROM certificate_workflows WHERE request_id=?",
      )
      .bind(x.input.request_id)
      .first("last_error"),
    "stage_budget_exhausted",
  );
});

test('changed issuer exposes blocked original task without forwarding it to another issuer',async t=>{
 const x=await fixture(t),env={...x.f.env,...settings},original=new CertificateWorkflowRunner(env),id=x.input.request_id;
 await original.repo.start(x.p,{...x.input,machine_id:x.machine,node_id:x.node.node_id,server_name:x.node.settings.server_name},original.issuer.binding(),true);
 let calls=0;const changed=new CertificateIssuer({...env,CERTIFICATE_ISSUER_ID:crypto.randomUUID()},(async()=>{calls++;throw Error('must not dispatch');}) as typeof fetch);
 await new CertificateWorkflowRunner(env,changed).runPending();
 const w=(await original.repo.publicStatus(x.p,x.machine,x.node.node_id,id)).workflow!;
 assert.equal(w.state,'attention');assert.equal(w.last_error,'execution_unavailable');assert.equal(calls,0);
 assert.deepEqual(await original.repo.due(),[]);
 await assert.rejects(original.repo.resume(x.p,x.machine,x.node.node_id,id,w.revision,changed.binding()));
 await original.repo.resume(x.p,x.machine,x.node.node_id,id,w.revision,original.issuer.binding());
 assert.deepEqual(await original.repo.due(),[id]);
});
