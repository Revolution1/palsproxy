import test from "node:test";
import assert from "node:assert/strict";
import { ready } from "./fixtures/certificate-dns.ts";
import { CertificateWorkflowCancellationRepository } from "../src/repositories/certificate-workflow-cancellation.ts";
import { CertificateWorkflowRunner } from "../src/services/certificate-workflow-runner.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
import { CertificateTXTOperationsService } from "../src/services/certificate-txt-operations.ts";
import { CertificateOrdersRepository } from "../src/repositories/certificate-orders.ts";
import { CertificateTXTOperationsRepository } from "../src/repositories/certificate-txt-operations.ts";
async function setup(t: Parameters<typeof ready>[0]) {
  const x = await ready(t);
  const repo = new CertificateWorkflowCancellationRepository(x.env.DB),
    issuer = new CertificateIssuer(x.env, (async () => {
      throw new Error("No new issuer writes allowed");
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
  return { ...x, repo, issuer };
}
test("cancellation fences old leases and live issuance, then cleans only original TXT after node pause", async (t) => {
  const x = await setup(t),
    id = x.input.request_id;
  const old = (await x.repo.claim(id, x.issuer.binding()))!;
  await new CertificateTXTOperationsRepository(x.env.DB).db
    .prepare(
      "UPDATE certificate_workflows SET lease_token=NULL,lease_until=NULL WHERE request_id=?",
    )
    .bind(id)
    .run();
  await x.repo.request(x.p, x.machine, x.node.node_id, id, old.revision);
  await assert.rejects(x.repo.advance(old, "order"));
  const cleanup = (await x.repo.claimCleanup(id, x.issuer.binding()))!;
  await assert.rejects(
    new CertificateOrdersRepository(x.env.DB).prepare(
      cleanup,
      id,
      x.issuer.binding(),
    ),
  );
  await assert.rejects(x.repo.advance(cleanup, "issuance"));
  await assert.rejects(x.repo.complete(cleanup));
  await assert.rejects(
    new CertificateOrdersRepository(x.env.DB).prepare(
      x.p,
      id,
      x.issuer.binding(),
    ),
  );
  await x.repo.release(cleanup, 1);
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET next_run_at=0 WHERE request_id=?",
    )
    .bind(id)
    .run();
  await new CertificateWorkflowRunner(x.env, x.issuer).runPending();
  assert.equal(
    (await x.repo.publicStatus(x.p, x.machine, x.node.node_id, id)).workflow
      ?.state,
    "cancelled",
  );
  assert.equal(
    (await x.repo.read(x.p, x.machine, x.node.node_id, id)).state,
    "cancelled",
  );
});
test("cancellation removes recorded TXT with cleanup-only authority and preserves original receipt", async (t) => {
  const x = await ready(t),
    id = x.input.request_id,
    txt = new CertificateTXTOperationsRepository(x.env.DB);
  await x.repo.prepare(x.p, id, x.receipt);
  await txt.prepare(x.p, id, "a".repeat(32));
  await txt.claim(x.p, id);
  const record = {
    id: "b".repeat(32),
    name: x.receipt.proof.name,
    type: "TXT",
    content: x.receipt.proof.value,
    ttl: 60,
    proxied: false,
    version: "v1",
  };
  await txt.recordPresent(id, record);
  const repo = new CertificateWorkflowCancellationRepository(x.env.DB),
    issuer = new CertificateIssuer(x.env),
    binding = issuer.binding();
  await repo.start(
    x.p,
    {
      ...x.input,
      machine_id: x.machine,
      node_id: x.node.node_id,
      server_name: x.node.settings.server_name,
    },
    binding,
    true,
  );
  await repo.request(x.p, x.machine, x.node.node_id, id, 1);
  await x.f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(x.node.node_id)
    .run();
  let removed = false,
    calls = 0;
  const provider = {
    async certificateTXTSnapshot() {
      return {
        name: record.name,
        records: removed ? [] : [record],
        marked: new Set([record.id]),
      };
    },
    async recoverCertificateTXT() {
      throw new Error("unexpected recovery");
    },
    async createCertificateTXT() {
      throw new Error("creation forbidden");
    },
    async deleteCertificateTXT(
      _name: string,
      _value: string,
      op: string,
      before: unknown,
      guard?: () => Promise<void>,
    ) {
      assert.equal(op, id);
      assert.deepEqual(before, record);
      await guard!();
      removed = true;
      calls++;
      return { state: "accepted" as const };
    },
  };
  const service = new CertificateTXTOperationsService(
    x.env,
    issuer,
    () => provider as any,
  );
  await new CertificateWorkflowRunner(x.env, issuer, service).runPending();
  assert.equal(calls, 1);
  assert.equal(
    (await repo.publicStatus(x.p, x.machine, x.node.node_id, id)).workflow
      ?.state,
    "cancelled",
  );
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT state FROM certificate_txt_operations WHERE request_id=?",
      )
      .bind(id)
      .first("state"),
    "cleaned",
  );
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT count(*) AS n FROM certificate_orders WHERE request_id=?",
      )
      .bind(id)
      .first("n"),
    1,
  );
});
test("changed DNS grant blocks cleanup and reserves the original task", async (t) => {
  const x = await setup(t),
    id = x.input.request_id;
  await x.repo.request(x.p, x.machine, x.node.node_id, id, 1);
  await x.f.db
    .prepare(
      "UPDATE dns_connections SET status='revoked',token_sealed=NULL,revision=revision+1 WHERE id=?",
    )
    .bind(x.dns.id)
    .run();
  await new CertificateWorkflowRunner(x.env, x.issuer).runPending();
  const w = (await x.repo.publicStatus(x.p, x.machine, x.node.node_id, id))
    .workflow!;
  assert.equal(w.state, "cancel_requested");
  assert.equal(w.last_error, "authorization_changed");
  assert.notEqual(
    (await x.repo.read(x.p, x.machine, x.node.node_id, id)).state,
    "cancelled",
  );
});

test("unknown original order remains reserved and recovery never creates a replacement", async (t) => {
  const { fixture, csr } = await import("./fixtures/certificate-task.ts");
  const x = await fixture(t);
  const env = {
    ...x.f.env,
    CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
    CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
    CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
    CERTIFICATE_ISSUER_ACCOUNT_URL:
      "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
    CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
  };
  const calls: string[] = [];
  const issuer = new CertificateIssuer(env, (async (url: any) => {
    calls.push(String(url));
    return new Response("", { status: 503 });
  }) as typeof fetch);
  const repo = new CertificateWorkflowCancellationRepository(x.f.db);
  const task = await repo.start(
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
  await x.svc.submitCSR(x.hash, await csr(task));
  const orders = new CertificateOrdersRepository(x.f.db);
  await orders.prepare(x.p, x.input.request_id, issuer.binding());
  await orders.claim(x.p, x.input.request_id);
  const path = `/machines/${x.machine}/nodes/${x.node.node_id}/certificate-tasks/${x.input.request_id}/workflow/cancel`;
  assert.equal(
    (await x.f.request(path, "bob", "POST", {}, { "If-Match": '"1"' })).status,
    404,
  );
  assert.equal(
    (await x.f.request(path, "alice", "POST", {}, { "If-Match": '"1"' }))
      .status,
    200,
  );
  assert.equal(
    (await x.f.request(path, "alice", "POST", {}, { "If-Match": '"1"' }))
      .status,
    409,
  );
  await new CertificateWorkflowRunner(env, issuer).runPending();
  assert.equal(calls.length, 1);
  assert(calls[0].includes("lookup"));
  assert.equal(
    (
      await repo.publicStatus(
        x.p,
        x.machine,
        x.node.node_id,
        x.input.request_id,
      )
    ).workflow?.state,
    "cancel_requested",
  );
  await assert.rejects(
    x.f.db
      .prepare("UPDATE certificate_tasks SET state='cancelled' WHERE id=?")
      .bind(x.input.request_id)
      .run(),
  );
  assert.notEqual(
    (await repo.read(x.p, x.machine, x.node.node_id, x.input.request_id)).state,
    "cancelled",
  );
});

test('expired cleanup lease at retry limit can resume without extending the cleanup window',async t=>{
 const x=await setup(t),id=x.input.request_id,b=x.issuer.binding();
 await x.repo.request(x.p,x.machine,x.node.node_id,id,1);
 const a=(await x.repo.claimCleanup(id,b))!;
 const until=await x.f.db.prepare('SELECT cleanup_until FROM certificate_workflows WHERE request_id=?').bind(id).first('cleanup_until');
 await x.f.db.prepare('UPDATE certificate_workflows SET lease_until=unixepoch()-1,attempts=12 WHERE request_id=?').bind(id).run();
 assert.equal(await x.repo.claimCleanup(id,b),null);
 const row=await x.f.db.prepare('SELECT revision,lease_token,last_error FROM certificate_workflows WHERE request_id=?').bind(id).first<{revision:number;lease_token:string|null;last_error:string}>();
 assert.equal(row!.lease_token,null);assert.equal(row!.last_error,'stage_budget_exhausted');
 await assert.rejects(x.repo.finish(a));
 await x.repo.resumeCleanup(x.p,x.machine,x.node.node_id,id,row!.revision,b);
 assert.equal(await x.f.db.prepare('SELECT cleanup_until FROM certificate_workflows WHERE request_id=?').bind(id).first('cleanup_until'),until);
 await new CertificateWorkflowRunner(x.env,x.issuer).runPending();
 assert.equal((await x.repo.publicStatus(x.p,x.machine,x.node.node_id,id)).workflow?.state,'cancelled');
});
test('issuer mismatch leaves actionable cleanup state instead of occupying every scheduler scan',async t=>{
 const x=await setup(t),id=x.input.request_id,b=x.issuer.binding();
 await x.repo.request(x.p,x.machine,x.node.node_id,id,1);
 const changed={...b,issuer_id:crypto.randomUUID()};
 assert.equal(await x.repo.claimCleanup(id,changed),null);
 const state=(await x.repo.publicStatus(x.p,x.machine,x.node.node_id,id)).workflow!;
 assert.equal(state.state,'cancel_requested');assert.equal(state.last_error,'execution_unavailable');
 assert.deepEqual(await x.repo.dueCleanup(),[]);
 await assert.rejects(x.repo.resumeCleanup(x.p,x.machine,x.node.node_id,id,state.revision,changed));
 await x.repo.resumeCleanup(x.p,x.machine,x.node.node_id,id,state.revision,b);
 assert.deepEqual(await x.repo.dueCleanup(),[id]);
});
