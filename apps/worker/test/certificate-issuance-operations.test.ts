import test from "node:test";
import assert from "node:assert/strict";
import { ready } from "./fixtures/certificate-dns.ts";
import { CertificateChallengeOperationsRepository } from "../src/repositories/certificate-challenge-operations.ts";
import { CertificateIssuanceOperationsService } from "../src/services/certificate-issuance-operations.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
async function setup(t: Parameters<typeof ready>[0]) {
  const x = await ready(t);
  const { challenge_url, challenge_state, name, value, ...proof } =
    x.receipt.proof;
  const valid = {
    ...x.receipt,
    proof: { ...proof, authorization_state: "valid" },
  };
  await x.repo.prepare(x.p, x.input.request_id, valid);
  const challenges = new CertificateChallengeOperationsRepository(x.env.DB);
  await challenges.prepare(x.p, x.input.request_id);
  await challenges.recordValid(x.input.request_id, valid);
  const { proof: _, ...order } = valid;
  const response = {
    ...order,
    issuance_state: "issued",
    certificate: {
      request_id: proof.request_id,
      machine_id: proof.machine_id,
      node_id: proof.node_id,
      node_revision: proof.node_revision,
      server_name: proof.server_name,
      csr_sha256: order.csr_sha256,
      order_url: order.order_url,
      certificate_url:
        "https://acme-staging-v02.api.letsencrypt.org/acme/cert/1",
      chain_pem:
        "-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n",
      fingerprint_sha256: "b".repeat(64),
      not_before: "2026-11-05T00:00:00Z",
      not_after: "2026-12-05T00:00:00Z",
    },
  };
  const calls: string[] = [];
  const flags = { lost: false, missing: false, changed: false, after: async () => {} };
  const issuer = new CertificateIssuer(x.env, (async (url) => {
    calls.push(new URL(String(url)).pathname.split("/").at(-1)!);
    await flags.after();
    if (flags.missing && String(url).endsWith("/issue-recover"))
      return Response.json({error:"claim_not_found"}, {status:404});
    if (flags.lost) return new Response(null, { status: 503 });
    return Response.json(
      flags.changed
        ? {
            ...response,
            certificate: { ...response.certificate, node_revision: 2 },
          }
        : response,
    );
  }) as typeof fetch);
  const service = new CertificateIssuanceOperationsService(x.env, issuer);
  const args = [x.p, x.machine, x.node.node_id, x.input.request_id] as const;
  return { ...x, service, args, calls, flags, response };
}
test("issuance claims once concurrently, retains immutable result and never equates it to deployment", async (t) => {
  const x = await setup(t);
  await Promise.allSettled([
    x.service.execute(...x.args, "start"),
    x.service.execute(...x.args, "start"),
  ]);
  assert.equal((await x.service.execute(...x.args, "read")).state, "issued");
  assert.equal(x.calls.filter((c) => c === "issue").length, 1);
  const count = x.calls.length;
  await x.service.execute(...x.args, "start");
  await x.service.execute(...x.args, "retry");
  await x.service.execute(...x.args, "recover");
  assert.equal(x.calls.length, count);
  await x.service.repo.recordIssued(x.input.request_id, x.response);
  await assert.rejects(
    x.service.repo.recordIssued(x.input.request_id, {
      ...x.response,
      certificate: {
        ...x.response.certificate,
        fingerprint_sha256: "c".repeat(64),
      },
    }),
  );
  for (const sql of [
    "DELETE FROM certificate_issuance_operations",
    "UPDATE certificate_issuance_operations SET state='prepared',receipt_json=NULL",
  ]) {
    await assert.rejects(x.f.db.prepare(sql).run());
  }
  assert.equal(
    (
      await x.service.tasks.read(
        x.p,
        x.machine,
        x.node.node_id,
        x.input.request_id,
      )
    ).state,
    "csr_ready",
  );
});
test("confirmed missing finalize claim is replayed only for authorized start, never read-only recovery", async (t) => {
  const x = await setup(t);
  x.flags.lost = true;
  await x.service.execute(...x.args, "start");
  x.flags.lost = false;
  x.flags.missing = true;
  assert.equal((await x.service.execute(...x.args, "recover")).state, "submitted");
  assert.deepEqual(x.calls, ["issue", "issue-recover"]);
  assert.equal((await x.service.execute(...x.args, "start")).state, "issued");
  assert.deepEqual(x.calls, ["issue", "issue-recover", "issue-recover", "issue"]);
});
test("revocation during missing-claim lookup prevents automatic replay", async (t) => {
  const x = await setup(t);
  x.flags.lost = true;
  await x.service.execute(...x.args, "start");
  x.flags.lost = false;
  x.flags.missing = true;
  x.flags.after = async () => {
    await x.f.db.prepare("UPDATE node_instances SET paused=1 WHERE id=?").bind(x.node.node_id).run();
  };
  await assert.rejects(x.service.execute(...x.args, "start"));
  assert.deepEqual(x.calls, ["issue", "issue-recover"]);
});
test("unknown issuance stays submitted, explicit retry reuses claim and recovery is read-only", async (t) => {
  const x = await setup(t);
  x.flags.lost = true;
  assert.equal(
    (await x.service.execute(...x.args, "start")).state,
    "submitted",
  );
  await x.service.execute(...x.args, "start");
  assert.deepEqual(x.calls, ["issue", "issue-recover"]);
  await x.service.execute(...x.args, "retry");
  assert.equal(x.calls.at(-1), "issue");
  x.flags.lost = false;
  x.flags.changed = true;
  assert.equal(
    (await x.service.execute(...x.args, "recover")).state,
    "submitted",
  );
  x.flags.changed = false;
  assert.equal((await x.service.execute(...x.args, "recover")).state, "issued");
});
test("issuance rejects stale or mismatched resources while preserving late factual results", async (t) => {
  const x = await setup(t);
  await assert.rejects(
    x.service.execute(
      x.p,
      crypto.randomUUID(),
      x.node.node_id,
      x.input.request_id,
      "start",
    ),
  );
  assert.equal(x.calls.length, 0);
  x.flags.after = async () => {
    await x.f.db
      .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
      .bind(x.node.node_id)
      .run();
  };
  assert.equal((await x.service.execute(...x.args, "start")).state, "issued");
  assert.equal(
    (await x.service.repo.read(x.p, x.input.request_id)).state,
    "issued",
  );
  const y = await setup(t);
  await y.f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(y.node.node_id)
    .run();
  await assert.rejects(y.service.execute(...y.args, "start"));
  assert.equal(y.calls.length, 0);
});
test("submitted issuance cannot dispatch after revocation but can recover original facts", async (t) => {
  const x = await setup(t);
  x.flags.lost = true;
  await x.service.execute(...x.args, "start");
  await x.f.db
    .prepare("UPDATE dns_connections SET status='revoked',token_sealed=NULL WHERE id=?")
    .bind(x.dns.id)
    .run();
  await assert.rejects(x.service.execute(...x.args, "retry"));
  assert.equal(x.calls.length, 1);
  x.flags.lost = false;
  assert.equal((await x.service.execute(...x.args, "recover")).state, "issued");
});

test("issuance automation rejects foreign members and permits owned recovery", async (t) => {
  const x = await setup(t);
  const { digest } = await import("../src/services/setup.ts");

  const reader = await x.f.createKey(
    "bob",
  );
  const rp = {
    ...x.p,
    id: x.f.ids.bob,
    kind: "key" as const,
    key_id: reader.key.id,
    hash: await digest(reader.token),
  };
  await assert.rejects(
    x.service.execute(
      rp,
      x.machine,
      x.node.node_id,
      x.input.request_id,
      "start",
    ),
  );
  assert.equal(x.calls.length, 0);
  x.flags.lost = true;
  await x.service.execute(...x.args, "start");
  await assert.rejects(
    x.service.repo.recordIssued(x.input.request_id, {
      ...x.response,
      account_key_sha256: "c".repeat(64),
    }),
  );
  await assert.rejects(
    x.service.repo.recordIssued(x.input.request_id, {
      ...x.response,
      certificate: { ...x.response.certificate, node_revision: 9 },
    }),
  );
  assert.equal(
    (await x.service.repo.read(x.p, x.input.request_id)).state,
    "submitted",
  );
  await assert.rejects(
    x.service.execute(
      rp,
      x.machine,
      x.node.node_id,
      x.input.request_id,
      "retry",
    ),
  );
  await assert.rejects(x.service.execute(rp, x.machine, x.node.node_id, x.input.request_id, "recover"));
  const ownKey = await x.f.createKey("alice");
  const recovery = { ...x.p, kind: "key" as const, key_id: ownKey.key.id, hash: await digest(ownKey.token) };
  x.flags.lost = false;
  assert.equal(
    (
      await x.service.execute(
        recovery,
        x.machine,
        x.node.node_id,
        x.input.request_id,
        "recover",
      )
    ).state,
    "issued",
  );
});
