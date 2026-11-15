import test from "node:test";
import assert from "node:assert/strict";
import { ready } from "./fixtures/certificate-dns.ts";
import { CertificateTXTOperationsService } from "../src/services/certificate-txt-operations.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
import { DNSProviderError } from "../src/adapters/cloudflare-dns.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import type { certificateTXTRecordSchema } from "../src/domain/certificate-txt.ts";
import type { z } from "@palsproxy/contracts";
async function setup(t: Parameters<typeof ready>[0]) {
  const data = await ready(t);
  await data.repo.prepare(data.p, data.input.request_id, data.receipt);
  let current: z.infer<typeof certificateTXTRecordSchema> | null = null,
    creates = 0,
    deletes = 0;
  const stored = {
    id: "b".repeat(32),
    name: data.receipt.proof.name,
    type: "TXT",
    content: data.receipt.proof.value,
    ttl: 60,
    proxied: false,
    version: "v1",
  };
  const faults = {
    lostCreate: false,
    undelivered: false,
    lostDelete: false,
    beforeCreate: async () => {},
    beforeDelete: async () => {},
  };
  const provider = {
    async certificateTXTSnapshot() {
      return {
        name: stored.name,
        records: current ? [current] : [],
        marked: new Set(current ? [current.id] : []),
      };
    },
    async recoverCertificateTXT() {
      return current
        ? { state: "found" as const, record: current }
        : { state: "missing" as const };
    },
    async createCertificateTXT(
      _name: string,
      _value: string,
      _op: string,
      guard?: () => Promise<void>,
    ) {
      await faults.beforeCreate();
      await guard?.();
      creates++;
      if (!faults.undelivered) current = { ...stored };
      if (faults.lostCreate || faults.undelivered)
        throw new DNSProviderError("outcome_unknown");
      return { state: "accepted" as const, id: stored.id };
    },
    async deleteCertificateTXT(
      _name: string,
      _value: string,
      _op: string,
      before: unknown,
      guard?: () => Promise<void>,
    ) {
      await faults.beforeDelete();
      await guard?.();
      assert.deepEqual(before, current);
      deletes++;
      current = null;
      if (faults.lostDelete) throw new DNSProviderError("outcome_unknown");
      return { state: "accepted" as const };
    },
  };
  let observed = data.receipt;
  const issuer = new CertificateIssuer(data.env, (async () =>
    Response.json(observed)) as typeof fetch);
  const service = () =>
    new CertificateTXTOperationsService(data.env, issuer, () => provider);
  return {
    ...data,
    service,
    faults,
    stored,
    setRecord: (r: typeof current) => {
      current = r;
    },
    setProof: (r: typeof observed) => {
      observed = r;
    },
    counts: () => ({ creates, deletes }),
  };
}

test("TXT operations persist one submission, recover lost responses and clean original record after node pause", async (t) => {
  const x = await setup(t),
    args = [x.p, x.machine, x.node.node_id, x.input.request_id] as const;
  x.faults.lostCreate = true;
  const results = await Promise.allSettled([
    x.service().execute(...args),
    x.service().execute(...args),
  ]);
  assert.ok(results.some((r) => r.status === "fulfilled"));
  assert.equal(x.counts().creates, 1);
  assert.equal((await x.service().recover(...args)).state, "present");
  await x.f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(x.node.node_id)
    .run();
  x.faults.lostDelete = true;
  assert.equal((await x.service().cleanup(...args)).state, "cleaned");
  assert.equal((await x.service().cleanup(...args)).state, "cleaned");
  assert.equal(x.counts().deletes, 1);
  await assert.rejects(
    x.f.db
      .prepare("UPDATE certificate_txt_operations SET state='prepared'")
      .run(),
  );
  await assert.rejects(
    x.f.db.prepare("DELETE FROM certificate_txt_operations").run(),
  );
});

test("missing results never authorize another TXT create and delayed original evidence can recover", async (t) => {
  const x = await setup(t),
    args = [x.p, x.machine, x.node.node_id, x.input.request_id] as const;
  x.faults.undelivered = true;
  assert.equal((await x.service().execute(...args)).state, "submitting");
  assert.equal((await x.service().execute(...args)).state, "submitting");
  assert.equal(x.counts().creates, 1);
  await assert.rejects(x.service().cleanup(...args));
  x.setRecord(x.stored);
  assert.equal((await x.service().recover(...args)).state, "present");
  assert.equal(x.counts().creates, 1);
});

test("revocation in final provider preflight stops the mutation after durable claim", async (t) => {
  const x = await setup(t),
    args = [x.p, x.machine, x.node.node_id, x.input.request_id] as const;
  x.faults.beforeCreate = async () => {
    await new DNSConnectionsService(x.env, x.p).revoke(
      x.dns.id,
      1,
      "final-txt-revoke",
    );
  };
  await assert.rejects(x.service().execute(...args));
  assert.equal(x.counts().creates, 0);
  assert.equal(
    (
      await x.f.db
        .prepare("SELECT state FROM certificate_txt_operations")
        .first()
    )?.state,
    "submitting",
  );
});

test("fresh CA proof changes block TXT creation and valid authorization skips the write", async (t) => {
  const x = await setup(t),
    args = [x.p, x.machine, x.node.node_id, x.input.request_id] as const;
  x.setProof({
    ...x.receipt,
    proof: { ...x.receipt.proof, value: "b".repeat(43) },
  });
  await assert.rejects(x.service().execute(...args));
  assert.equal(x.counts().creates, 0);
  const { challenge_url, challenge_state, name, value, ...proof } =
    x.receipt.proof;
  x.setProof({
    ...x.receipt,
    proof: { ...proof, authorization_state: "valid" },
  } as typeof x.receipt);
  assert.equal((await x.service().execute(...args)).state, "not_required");
  assert.equal((await x.service().execute(...args)).state, "not_required");
  assert.equal(x.counts().creates, 0);
});

test('background TXT execution uses only the workflow DNS connection and current lease',async t=>{
 const x=await setup(t);
 const {CertificateWorkflowsRepository}=await import('../src/repositories/certificate-workflows.ts');
 const {certificateDNSGrant}=await import('../src/services/certificate-dns-grant.ts');
 const workflows=new CertificateWorkflowsRepository(x.env.DB),binding=new CertificateIssuer(x.env).binding();
 await workflows.start(x.p,{...x.input,machine_id:x.machine,node_id:x.node.node_id,server_name:x.node.settings.server_name},binding,true);
 const a=(await workflows.claim(x.input.request_id,binding))!;
 await assert.rejects(certificateDNSGrant(x.env,a,crypto.randomUUID(),1));
 const result=await x.service().execute(a,x.machine,x.node.node_id,x.input.request_id);
 assert.equal(result.state,'present');assert.equal(x.counts().creates,1);
 await workflows.release(a,1);
 await assert.rejects(x.service().execute(a,x.machine,x.node.node_id,x.input.request_id));assert.equal(x.counts().creates,1);
});
