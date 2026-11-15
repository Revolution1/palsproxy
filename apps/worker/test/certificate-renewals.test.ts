import {scheduled} from "../src/scheduled.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { loaded } from "./fixtures/loaded-certificate.ts";
import { CertificateRenewalsService } from "../src/services/certificate-renewals.ts";
import { certificateRenewalAt } from "../src/domain/certificate-renewal.ts";
test("renewal uses certificate lifetime including short-lived certificates", () => {
  assert.equal(
    certificateRenewalAt("2026-01-01T00:00:00Z", "2026-01-04T00:00:00Z"),
    Date.parse("2026-01-03T00:00:00Z") / 1000,
  );
  assert.throws(() => certificateRenewalAt("bad", "bad"));
});
test("explicit renewal authorization schedules one independent task and disabling fences it while keeping the old selection", async (t) => {
  const x = await loaded(t),
    svc = new CertificateRenewalsService(x.env),
    node = x.node.node_id;
  const before = await svc.read(x.p, x.machine, node);
  assert.equal(before.policy, null);
  const configured = await svc.configure(x.p, x.machine, node, {
    enabled: true,
    request_id: x.input.request_id,
    revision: 0,
  });
  assert.equal(configured.policy?.state, "active");
  assert.equal(
    configured.policy?.next_run_at,
    certificateRenewalAt(x.certificate.not_before, x.certificate.not_after),
  );
  await assert.rejects(
    svc.configure(x.p, x.machine, node, {
      enabled: true,
      request_id: x.input.request_id,
      revision: 0,
    }),
  );
  await x.f.db
    .prepare(
      "UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?",
    )
    .bind(node)
    .run();
  const event={scheduledTime:300000,cron:"4-59/5 * * * *",noRetry(){}};
  await Promise.all([scheduled(event,x.env),scheduled(event,x.env)]);
  const policy = (await svc.read(x.p, x.machine, node)).policy!;
  assert(policy.active_request_id);
  assert.notEqual(policy.active_request_id, x.input.request_id);
  const child = await x.runner.repo.read(
    x.p,
    x.machine,
    node,
    policy.active_request_id,
  );
  assert.equal(child.authorization_current, true);
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT count(*) AS n FROM certificate_tasks WHERE renewal_node_id=?",
      )
      .bind(node)
      .first("n"),
    1,
  );
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT request_id FROM node_certificate_selections WHERE node_id=?",
      )
      .bind(node)
      .first("request_id"),
    x.input.request_id,
  );
  await svc.configure(x.p, x.machine, node, {
    enabled: false,
    request_id: x.input.request_id,
    revision: policy.revision,
  });
  await scheduled({scheduledTime:300000,cron:"4-59/5 * * * *",noRetry(){}},x.env);
  assert.equal(await x.f.db.prepare("SELECT count(*) AS n FROM certificate_tasks WHERE renewal_node_id=?").bind(node).first("n"),1);
  assert.equal(
    (await x.runner.repo.read(x.p, x.machine, node, policy.active_request_id))
      .authorization_current,
    false,
  );
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT request_id FROM node_certificate_selections WHERE node_id=?",
      )
      .bind(node)
      .first("request_id"),
    x.input.request_id,
  );
});
test("owner suspension and restoration do not silently restore renewal authorization", async (t) => {
  const x = await loaded(t),
    svc = new CertificateRenewalsService(x.env),
    node = x.node.node_id;
  await svc.configure(x.p, x.machine, node, {
    enabled: true,
    request_id: x.input.request_id,
    revision: 0,
  });
  await x.f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(x.p.id)
    .run();
  await x.f.db
    .prepare("UPDATE members SET status='active' WHERE id=?")
    .bind(x.p.id)
    .run();
  const policy = await x.f.db
    .prepare(
      "SELECT state,last_error FROM certificate_renewal_policies WHERE node_id=?",
    )
    .bind(node)
    .first();
  assert.deepEqual(policy, {
    state: "attention",
    last_error: "authorization_changed",
  });
  await svc.runPending();
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT count(*) AS n FROM certificate_tasks WHERE renewal_node_id=?",
      )
      .bind(node)
      .first("n"),
    0,
  );
});

test("renewal resumes its original failed child, confirms replacement loading and schedules from the replacement lifetime", async (t) => {
  const x = await loaded(t),
    svc = new CertificateRenewalsService(x.env),
    node = x.node.node_id;
  await svc.configure(x.p, x.machine, node, {
    enabled: true,
    request_id: x.input.request_id,
    revision: 0,
  });
  await x.f.db
    .prepare(
      "UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?",
    )
    .bind(node)
    .run();
  await svc.runPending();
  const id = (await svc.read(x.p, x.machine, node)).policy!.active_request_id!;
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET state='attention',last_error='execution_unavailable' WHERE request_id=?",
    )
    .bind(id)
    .run();
  await x.f.db
    .prepare(
      "UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?",
    )
    .bind(node)
    .run();
  await svc.runPending();
  assert.equal(
    (await svc.read(x.p, x.machine, node)).policy!.last_error,
    "renewal_failed",
  );
  const { CertificateWorkflowsService } =
    await import("../src/services/certificate-workflows.ts");
  const status = (await x.runner.repo.publicStatus(x.p, x.machine, node, id))
    .workflow!;
  await new CertificateWorkflowsService(x.env).resume(
    x.p,
    x.machine,
    node,
    id,
    status.revision,
  );
  const child = await x.runner.repo.read(x.p, x.machine, node, id),
    { csr } = await import("./fixtures/certificate-task.ts");
  await x.svc.submitCSR(x.hash, await csr(child));
  const { CertificateOrdersRepository } =
    await import("../src/repositories/certificate-orders.ts");
  const orders = new CertificateOrdersRepository(x.f.db);
  await orders.prepare(x.p, id, x.runner.issuer.binding());
  const claim = await orders.claim(x.p, id),
    url = "https://acme-staging-v02.api.letsencrypt.org/acme/order/2";
  await orders.recordCreated(id, claim.claim_id, url);
  const { challenge_url, challenge_state, name, value, ...proof } =
    x.receipt.proof;
  const receipt = {
    ...x.receipt,
    request_id: id,
    claim_id: claim.claim_id,
    csr_sha256: claim.csr_sha256,
    order_url: url,
    proof: {
      ...proof,
      request_id: id,
      order_url: url,
      authorization_state: "valid",
    },
  };
  const { CertificateDNSPreparationsRepository } =
    await import("../src/repositories/certificate-dns-preparations.ts");
  await new CertificateDNSPreparationsRepository(x.f.db).prepare(
    x.p,
    id,
    receipt,
  );
  const { CertificateChallengeOperationsRepository } =
    await import("../src/repositories/certificate-challenge-operations.ts");
  const challenges = new CertificateChallengeOperationsRepository(x.f.db);
  await challenges.prepare(x.p, id);
  await challenges.recordValid(id, receipt);
  const { CertificateIssuanceOperationsRepository } =
    await import("../src/repositories/certificate-issuance-operations.ts");
  const issuance = new CertificateIssuanceOperationsRepository(x.f.db);
  await issuance.prepare(x.p, id);
  await issuance.claim(x.p, id);
  const certificate = {
    ...x.certificate,
    request_id: id,
    csr_sha256: claim.csr_sha256,
    order_url: url,
    fingerprint_sha256: "c".repeat(64),
    not_before: "2026-11-05T00:00:00Z",
    not_after: "2026-12-06T00:00:00Z",
  };
  const { proof: ignored, ...order } = receipt;
  await issuance.recordIssued(id, {
    ...order,
    issuance_state: "issued",
    certificate,
  });
  for (let i = 0; i < 6; i++) await x.runner.runPending();
  assert.equal(
    await x.f.db
      .prepare(
        "SELECT request_id FROM node_certificate_selections WHERE node_id=?",
      )
      .bind(node)
      .first("request_id"),
    x.input.request_id,
  );
  const { AgentIssuedCertificatesRepository } =
    await import("../src/repositories/agent-issued-certificates.ts");
  await new AgentIssuedCertificatesRepository(x.f.db).received(
    x.hash,
    x.machine,
    id,
    {
      request_id: id,
      csr_sha256: certificate.csr_sha256,
      fingerprint_sha256: certificate.fingerprint_sha256,
    },
  );
  await x.runner.runPending();
  const { reportLoaded } = await import("./fixtures/loaded-certificate.ts");
  await reportLoaded(x, certificate);
  await x.runner.runPending();
  assert.equal(
    (await x.runner.repo.publicStatus(x.p, x.machine, node, id)).workflow
      ?.state,
    "completed",
  );
  await x.f.db
    .prepare(
      "UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?",
    )
    .bind(node)
    .run();
  await svc.runPending();
  const policy = (await svc.read(x.p, x.machine, node)).policy!;
  assert.equal(policy.base_request_id, id);
  assert.equal(policy.active_request_id, null);
  assert.equal(policy.last_error, null);
  assert.equal(
    policy.next_run_at,
    certificateRenewalAt(certificate.not_before, certificate.not_after),
  );
});

test('renewal API delegates only current explicit machine and DNS grants and key revocation fences its child',async t=>{
 const x=await loaded(t),node=x.node.node_id,path=`/machines/${x.machine}/nodes/${node}/certificate-renewal`;
 const key=await x.f.createKey('alice',['machines:read','machines:write','dns:write'],{...x.f.policy,machines:{existing_ids:[x.machine],allow_create:false},dns_connections:{existing_ids:[x.dns.id],allow_create:false}});
 assert.equal((await x.f.request(path,'bob')).status,404);
 const response=await x.f.request(path,key.token,'PUT',{enabled:true,request_id:x.input.request_id,revision:0});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 const svc=new CertificateRenewalsService(x.env);await x.f.db.prepare('UPDATE certificate_renewal_policies SET next_run_at=0 WHERE node_id=?').bind(node).run();await svc.runPending();
 const child=(await svc.read(x.p,x.machine,node)).policy!.active_request_id!;assert(child);
 await x.f.db.prepare("UPDATE api_keys SET scopes='[]' WHERE id=?").bind(key.key.id).run();
 assert.equal((await svc.read(x.p,x.machine,node)).policy?.state,'attention');assert.equal((await x.runner.repo.read(x.p,x.machine,node,child)).authorization_current,false);
 assert.equal((await x.f.request(path,key.token,'PUT',{enabled:false,request_id:x.input.request_id,revision:2})).status,403);
});
