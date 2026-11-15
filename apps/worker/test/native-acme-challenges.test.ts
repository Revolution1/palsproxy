import test from "node:test";
import assert from "node:assert/strict";
import { origin } from "./fixtures/native-acme.ts";
import { NativeAcmeChallenges } from "../src/services/native-acme-challenges.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";

import { setup } from "./fixtures/native-acme-challenges.ts";

test("native challenge journal admits one CA acceptance and replays original receipt after restart", async t => {
  const f = await setup(t);
  await f.service.repo.prepare(f.p, f.claim.request_id);
  await f.service.repo.claim(f.p, f.claim.request_id);
  const receipts = await Promise.all([f.native.challenge("accept", f.challengeClaim), f.native.challenge("accept", f.challengeClaim)]);
  assert.ok(receipts.some(r => r.acceptance_state === "processing"));
  assert.equal(f.state.accepts, 1);
  const count = f.calls.length;
  const restarted = new NativeAcmeChallenges(f.native.orders, f.observer.resolver);
  assert.equal((await restarted.challenge("lookup", f.challengeClaim)).acceptance_state, "processing");
  assert.equal((await restarted.challenge("accept", f.challengeClaim)).acceptance_state, "processing");
  assert.equal(f.calls.length, count);
  await assert.rejects(restarted.challenge("accept", { ...f.challengeClaim, proof: { ...f.challengeClaim.proof, value: "b".repeat(43) } }));
  await assert.rejects(f.f.env.DB!.prepare("DELETE FROM certificate_native_actions WHERE request_id=?").bind(f.claim.request_id).run());
});

test("native lost acceptance recovers through CA authorization without a second submission", async t => {
  const f = await setup(t);
  f.state.lostAccept = true;
  const first = await f.service.start(...f.args);
  assert.equal(first.state, "submitted");
  assert.equal(f.state.accepts, 1);
  assert.equal((await f.native.challenge("accept", f.challengeClaim)).acceptance_state, "submitted");
  assert.equal(f.state.accepts, 1);
  f.state.auth = "valid"; f.state.order = "ready"; f.state.challengeCount = 0;
  const observed = await f.native.authorization(f.claim, origin + "/acme/order/1");
  assert.equal(observed.authorization.state, "valid");
  assert.equal((await f.service.recover(...f.args)).state, "authorization_valid");
});

test("native challenge blocks missing TXT, changed proof and revoked business authorization", async t => {
  const f = await setup(t);
  await assert.rejects(f.native.challenge("lookup", f.challengeClaim));
  assert.equal(await f.native.actions.read("challenge", f.challengeClaim), null);
  f.state.visible = false;
  await assert.rejects(f.native.challenge("accept", f.challengeClaim));
  assert.equal(f.state.accepts, 0);
  assert.equal(await f.native.actions.read("challenge", f.challengeClaim), null);
  f.state.visible = true;
  await assert.rejects(f.native.challenge("accept", { ...f.challengeClaim, proof: { ...f.challengeClaim.proof, value: "b".repeat(43) } }));
  await new DNSConnectionsService(f.f.env, f.p).revoke(f.dns.id, 1, "native-challenge-revoke");
  await assert.rejects(f.service.start(...f.args));
  assert.equal(f.state.accepts, 0);
});
