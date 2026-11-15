import test from "node:test";
import assert from "node:assert/strict";
import { NativeAcmeOrders } from "../src/services/native-acme-orders.ts";
import { CertificateOrderExecutionService } from "../src/services/certificate-order-execution.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";

import { ready, origin } from "./fixtures/native-acme.ts";

test("native order journal admits one concurrent CA write and survives executor recreation", async t => {
  const f = await ready(t);
  const results = await Promise.all([
    f.native.request("create", f.claim),
    new NativeAcmeOrders(f.f.env.DB!, f.client, f.pins).request("create", f.claim),
  ]);
  assert.ok(results.some(r => r.state === "order_known"));
  assert.equal(f.calls.filter(c => c.endsWith("/order")).length, 1);
  const count = f.calls.length;
  const restarted = new NativeAcmeOrders(f.f.env.DB!, f.client, f.pins);
  assert.equal((await restarted.request("lookup", f.claim)).order_url, origin + "/acme/order/1");
  assert.equal((await restarted.request("create", f.claim)).state, "order_known");
  assert.equal(f.calls.length, count);
});

test("native unknown newOrder remains submitted across replay; lookup never creates", async t => {
  const f = await ready(t, true);
  assert.equal((await f.native.request("lookup", f.claim)).state, "submitted");
  assert.equal(f.calls.length, 0);
  assert.equal(await f.native.repo.read(f.claim), null);
  assert.equal((await f.native.request("create", f.claim)).state, "submitted");
  const count = f.calls.length;
  const restarted = new NativeAcmeOrders(f.f.env.DB!, f.client, f.pins);
  assert.equal((await restarted.request("create", f.claim)).state, "submitted");
  assert.equal((await restarted.request("lookup", f.claim)).state, "submitted");
  assert.equal(f.calls.length, count);
  assert.equal(f.calls.filter(c => c.endsWith("/order")).length, 1);
});

test("native journal rejects changed claim/account/CSR and DB attempts to erase or rewrite history", async t => {
  const f = await ready(t);
  await f.native.request("create", f.claim);
  const count = f.calls.length;
  for (const change of [{ claim_id: crypto.randomUUID() }, { csr_sha256: "a".repeat(64) }, { server_name: "other.example.test" }, { issuer_id: crypto.randomUUID() }, { account_url: origin + "/acme/acct/2" }]) {
    await assert.rejects(f.native.request("create", { ...f.claim, ...change }));
    await assert.rejects(f.native.request("lookup", { ...f.claim, ...change }));
  }
  assert.equal(f.calls.length, count);
  for (const sql of [
    "DELETE FROM certificate_native_orders WHERE request_id=?",
    "UPDATE certificate_native_orders SET state='submitted',order_url=NULL WHERE request_id=?",
    "UPDATE certificate_native_orders SET order_url='https://acme-staging-v02.api.letsencrypt.org/acme/order/2' WHERE request_id=?",
    "UPDATE certificate_native_orders SET input_sha256='bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' WHERE request_id=?",
  ]) await assert.rejects(f.f.env.DB!.prepare(sql).bind(f.claim.request_id).run());
  assert.equal((await f.native.request("lookup", f.claim)).order_url, origin + "/acme/order/1");
});

test("native journal refuses unclaimed or altered original business intent before CA write", async t => {
  const f = await ready(t);
  for (const change of [{ claim_id: crypto.randomUUID() }, { node_revision: f.claim.node_revision + 1 }]) {
    await assert.rejects(f.native.repo.claim({ ...f.claim, ...change }));
  }
  assert.equal(f.calls.length, 0);
  assert.equal(await f.native.repo.read(f.claim), null);
});

test("native order driver reuses business authorization and safe receipt projection", async t => {
  const f = await ready(t);
  const service = new CertificateOrderExecutionService(f.f.env, f.native);
  const result = await service.retry(f.p, f.claim.request_id);
  assert.equal(result.state, "order_known");
  assert.equal("claim_id" in result, false);
  assert.equal("csr_pem" in result, false);
  const count = f.calls.length;
  await new DNSConnectionsService(f.f.env, f.p).revoke(f.dns.id, 1, "native-order-revoke");
  await assert.rejects(service.retry(f.p, f.claim.request_id), { code: "revision_conflict" });
  assert.equal((await service.recover(f.p, f.claim.request_id)).authorization_current, false);
  assert.equal(f.calls.length, count);
});
