import test from "node:test";
import assert from "node:assert/strict";
import { origin } from "./fixtures/native-acme.ts";
import { CertificateDNSPreparationsService } from "../src/services/certificate-dns-preparations.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";

import { observations } from "./fixtures/native-acme-observations.ts";

test("native DNS observations feed existing preparation service with exact order identity and fresh visibility", async t => {
  const f = await observations(t);
  const service = new CertificateDNSPreparationsService(f.f.env, f.observer);
  const prepared = await service.prepare(f.p, f.machine, f.node.node_id, f.claim.request_id);
  assert.equal(prepared.receipt.proof.authorization_url, origin + "/authz/1");
  assert.equal(prepared.receipt.proof.name, "_acme-challenge." + f.claim.server_name);
  const observed = await f.observer.visibility(f.claim, origin + "/acme/order/1");
  assert.equal(observed.visibility.state, "visible");
  assert.equal(observed.visibility.ttl, 120);
  assert.equal(observed.visibility.dnssec_verified, true);
  assert.equal(f.queries(), 1);
  const count = f.calls.length;
  await assert.rejects(f.observer.dns(f.claim, origin + "/acme/order/other"));
  assert.equal(f.calls.length, count);
  await new DNSConnectionsService(f.f.env, f.p).revoke(f.dns.id, 1, "native-dns-revoke");
  await assert.rejects(service.prepare(f.p, f.machine, f.node.node_id, f.claim.request_id));
});

test("native valid authorization omits challenge material and skips DNS even without challenges", async t => {
  const f = await observations(t);
  f.state.auth = "valid"; f.state.order = "ready"; f.state.challengeCount = 0;
  const observed = await f.observer.visibility(f.claim, origin + "/acme/order/1");
  assert.equal(observed.visibility.state, "not_required");
  assert.equal(observed.proof.value, undefined);
  assert.equal(observed.proof.challenge_url, undefined);
  assert.equal(f.queries(), 0);
  const authorization = await f.observer.authorization(f.claim, origin + "/acme/order/1");
  assert.equal(authorization.authorization.state, "valid");
});

test("native terminal CA observations remain facts and cannot produce usable DNS proof", async t => {
  const f = await observations(t);
  for (const [state, reason] of [["invalid", "authorization_invalid"], ["revoked", "authorization_revoked"], ["deactivated", "authorization_deactivated"], ["expired", "authorization_expired"]]) {
    f.state.auth = state; f.state.challengeCount = 0;
    const observed = await f.observer.authorization(f.claim, origin + "/acme/order/1");
    assert.equal(observed.authorization.state, "failed");
    assert.equal(observed.authorization.reason, reason);
    await assert.rejects(f.observer.dns(f.claim, origin + "/acme/order/1"));
  }
  f.state.auth = "valid"; f.state.order = "invalid";
  assert.equal((await f.observer.authorization(f.claim, origin + "/acme/order/1")).authorization.reason, "order_invalid");
  f.state.order = "ready"; f.state.expires = "2020-01-01T00:00:00Z";
  assert.equal((await f.observer.authorization(f.claim, origin + "/acme/order/1")).authorization.reason, "order_expired");
  await assert.rejects(f.observer.visibility(f.claim, origin + "/acme/order/1"));
  assert.equal(f.queries(), 0);
});
