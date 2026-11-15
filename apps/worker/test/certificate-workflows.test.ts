import test from "node:test";
import assert from "node:assert/strict";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { digest } from "../src/services/setup.ts";
import { fixture } from "./fixtures/certificate-task.ts";
import { CertificateWorkflowsRepository } from "../src/repositories/certificate-workflows.ts";
const binding = {
  issuer_origin: "https://issuer.example.invalid",
  issuer_id: "00000000-0000-4000-8000-000000000001",
  account_url: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  account_key_sha256: "a".repeat(64),
};
function pins(x: Awaited<ReturnType<typeof fixture>>) {
  return {
    ...x.input,
    machine_id: x.machine,
    node_id: x.node.node_id,
    server_name: x.node.settings.server_name,
  };
}
test("workflow creation is atomic, pins survive replay, and only one worker obtains a lease", async (t) => {
  const x = await fixture(t),
    r = new CertificateWorkflowsRepository(x.f.env.DB),
    input = pins(x);
  await x.f.db
    .prepare(
      "CREATE TRIGGER fail_workflow BEFORE INSERT ON certificate_workflows BEGIN SELECT RAISE(ABORT,'test rollback'); END",
    )
    .run();
  await assert.rejects(r.start(x.p, input, binding, true));
  assert.equal(
    await x.f.db
      .prepare("SELECT COUNT(*) AS n FROM certificate_tasks")
      .first("n"),
    0,
  );
  await x.f.db.prepare("DROP TRIGGER fail_workflow").run();
  await r.start(x.p, input, binding, true);
  await r.start(x.p, input, binding, true);
  await assert.rejects(
    r.start(
      x.p,
      input,
      { ...binding, issuer_id: "00000000-0000-4000-8000-000000000002" },
      true,
    ),
  );
  const claims = await Promise.all([
    r.claim(input.request_id, binding),
    r.claim(input.request_id, binding),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  const a = claims.find(Boolean)!;
  assert.equal(a.owner_id, x.p.id);
  assert.equal(a.kind, "certificate_workflow");
  assert.equal("hash" in a, false);
  await assert.rejects(async () => r.workflowGuard(a, crypto.randomUUID()));
  await r.release(a, 1);
  await assert.rejects(r.release(a, 1));
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET next_run_at=0 WHERE request_id=?",
    )
    .bind(input.request_id)
    .run();
  assert.equal(
    await r.claim(input.request_id, {
      ...binding,
      issuer_id: "00000000-0000-4000-8000-000000000002",
    }),
    null,
  );
  await x.f.db
    .prepare("UPDATE sessions SET revoked_at=unixepoch() WHERE member_id=?")
    .bind(x.p.id)
    .run();
  assert.ok(
    await r.claim(input.request_id, binding),
    "explicit task survives session logout",
  );
  await assert.rejects(
    x.f.db
      .prepare("UPDATE certificate_workflows SET deploy=0 WHERE request_id=?")
      .bind(input.request_id)
      .run(),
  );
});
test("workflow guard fences expired leases and current DNS revocation", async (t) => {
  const x = await fixture(t),
    r = new CertificateWorkflowsRepository(x.f.env.DB),
    input = pins(x);
  await r.start(x.p, input, binding, false);
  const a = (await r.claim(input.request_id, binding))!;
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET lease_until=0 WHERE request_id=?",
    )
    .bind(input.request_id)
    .run();
  const next = (await r.claim(input.request_id, binding))!;
  assert.ok(next);
  assert.notEqual(next.lease_token, a.lease_token);
  await assert.rejects(r.release(a, 1));
  await new DNSConnectionsService(x.f.env, x.p).revoke(
    x.dns.id,
    1,
    crypto.randomUUID(),
  );
  await assert.rejects(r.release(next, 1));
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET lease_until=0 WHERE request_id=?",
    )
    .bind(input.request_id)
    .run();
  assert.equal(await r.claim(input.request_id, binding), null);
});
test("workflow rejects current creator Key scope changes and suspended owners", async (t) => {
  const x = await fixture(t),
    r = new CertificateWorkflowsRepository(x.f.env.DB),
    input = pins(x);
  const key = await x.f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...x.f.policy,
      machines: { existing_ids: [x.machine], allow_create: false },
      dns_connections: { existing_ids: [x.dns.id], allow_create: false },
    },
  );
  const p = {
    ...x.p,
    kind: "key" as const,
    key_id: key.key.id,
    hash: await digest(key.token),
  };
  await r.start(p, input, binding, true);
  const a = (await r.claim(input.request_id, binding))!;
  await x.f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(r.release(a, 1));
  await x.f.db
    .prepare(
      "UPDATE certificate_workflows SET lease_until=0 WHERE request_id=?",
    )
    .bind(input.request_id)
    .run();
  assert.equal(await r.claim(input.request_id, binding), null);
  await x.f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(
      JSON.stringify(["machines:read", "machines:write", "dns:write"]),
      key.key.id,
    )
    .run();
  await x.f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(x.p.id)
    .run();
  assert.equal(await r.claim(input.request_id, binding), null);
});
test('safe task cancellation atomically cancels its workflow and invalidates the claimed lease',async t=>{
 const x=await fixture(t),r=new CertificateWorkflowsRepository(x.f.env.DB),input=pins(x);
 await r.start(x.p,input,binding,true);const a=(await r.claim(input.request_id,binding))!;
 await x.svc.repo.cancel(x.p,x.machine,x.node.node_id,input.request_id,1);
 const row=await x.f.db.prepare('SELECT state,lease_token,lease_until FROM certificate_workflows WHERE request_id=?').bind(input.request_id).first();
 assert.deepEqual(row,{state:'cancelled',lease_token:null,lease_until:null});
 await assert.rejects(r.release(a,1));assert.equal(await r.claim(input.request_id,binding),null);
});
