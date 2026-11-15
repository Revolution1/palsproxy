import test from "node:test";
import assert from "node:assert/strict";
import { ready } from "./fixtures/certificate-dns.ts";
import { CertificateDNSPreparationsService } from "../src/services/certificate-dns-preparations.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import { digest } from "../src/services/setup.ts";

test("DNS preparation persists one immutable original intent and replay does not refetch CA", async (t) => {
  const { env, p, input, machine, node, receipt, repo, f } = await ready(t);
  let calls = 0;
  const issuer = new CertificateIssuer(env, (async () => {
    calls++;
    return Response.json(receipt);
  }) as typeof fetch);
  const service = new CertificateDNSPreparationsService(env, issuer);
  const prepared = await service.prepare(
    p,
    machine,
    node.node_id,
    input.request_id,
  );
  assert.deepEqual(prepared.receipt, receipt);
  assert.deepEqual(
    await new CertificateDNSPreparationsService(env, issuer).prepare(
      p,
      machine,
      node.node_id,
      input.request_id,
    ),
    prepared,
  );
  assert.equal(calls, 1);
  const concurrent = await Promise.all([
    repo.prepare(p, input.request_id, receipt),
    repo.prepare(p, input.request_id, receipt),
  ]);
  assert.deepEqual(concurrent, [prepared, prepared]);
  assert.equal(
    (
      await f.db
        .prepare("SELECT count(*) n FROM certificate_dns_preparations")
        .first()
    )?.n,
    1,
  );
  await assert.rejects(
    repo.prepare(p, input.request_id, {
      ...receipt,
      proof: { ...receipt.proof, value: "b".repeat(43) },
    }),
  );
  await assert.rejects(
    f.db
      .prepare("UPDATE certificate_dns_preparations SET receipt_json='{}'")
      .run(),
  );
  await assert.rejects(
    f.db.prepare("DELETE FROM certificate_dns_preparations").run(),
  );
  assert.deepEqual(await repo.read(p, input.request_id), prepared);
});

test("preparation rejects a wrong retained order or task binding before creating any row", async (t) => {
  const { p, input, receipt, repo, f } = await ready(t);
  for (const change of [
    { claim_id: crypto.randomUUID() },
    { issuer_id: crypto.randomUUID() },
    { csr_sha256: "b".repeat(64) },
    { proof: { ...receipt.proof, node_revision: 2 } },
    {
      order_url: receipt.order_url + "2",
      proof: { ...receipt.proof, order_url: receipt.order_url + "2" },
    },
  ])
    await assert.rejects(
      repo.prepare(p, input.request_id, { ...receipt, ...change }),
    );
  assert.equal(
    (
      await f.db
        .prepare("SELECT count(*) n FROM certificate_dns_preparations")
        .first()
    )?.n,
    0,
  );
});

test("in-flight DNS authorization revocation prevents preparation and replay cannot bypass grants", async (t) => {
  const { env, p, input, machine, node, receipt, repo, f, dns } =
    await ready(t);
  const issuer = new CertificateIssuer(env, (async () => {
    await new DNSConnectionsService(env, p).revoke(
      dns.id,
      1,
      "dns-prepare-revoke",
    );
    return Response.json(receipt);
  }) as typeof fetch);
  await assert.rejects(
    new CertificateDNSPreparationsService(env, issuer).prepare(
      p,
      machine,
      node.node_id,
      input.request_id,
    ),
  );
  assert.equal(await repo.read(p, input.request_id), null);
  assert.equal(
    (
      await f.db
        .prepare("SELECT count(*) n FROM certificate_dns_preparations")
        .first()
    )?.n,
    0,
  );
});

test("DNS preparation requires both explicit Key resources and current task authorization", async (t) => {
  const { env, p, input, machine, node, receipt, repo, f, dns } =
    await ready(t);
  let calls = 0;
  const issuer = new CertificateIssuer(env, (async () => {
    calls++;
    return Response.json(receipt);
  }) as typeof fetch);
  const service = new CertificateDNSPreparationsService(env, issuer);
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [], allow_create: false },
    },
  );
  const kp = {
    ...p,
    kind: "key" as const,
    key_id: key.key.id,
    hash: await digest(key.token),
  };
  await assert.rejects(
    service.prepare(kp, machine, node.node_id, input.request_id),
  );
  assert.equal(calls, 0);
  await f.db
    .prepare("UPDATE api_keys SET resource_policy=? WHERE id=?")
    .bind(
      JSON.stringify({
        ...f.policy,
        machines: { existing_ids: [machine], allow_create: false },
        dns_connections: { existing_ids: [dns.id], allow_create: false },
      }),
      key.key.id,
    )
    .run();
  await service.prepare(kp, machine, node.node_id, input.request_id);
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(
    service.prepare(kp, machine, node.node_id, input.request_id),
  );
  assert.equal(calls, 1);
  await f.db
    .prepare("UPDATE node_instances SET paused=1 WHERE id=?")
    .bind(node.node_id)
    .run();
  await assert.rejects(
    service.prepare(p, machine, node.node_id, input.request_id),
  );
  assert.equal(await repo.read(p, input.request_id), null);
  assert.equal(calls, 1);
});

test("already validated authorization is retained without inventing a TXT write", async (t) => {
  const { p, input, receipt, repo } = await ready(t);
  const { challenge_url, challenge_state, name, value, ...proof } =
    receipt.proof;
  const valid = {
    ...receipt,
    proof: { ...proof, authorization_state: "valid" },
  };
  const saved = await repo.prepare(p, input.request_id, valid);
  assert.equal(saved.receipt.proof.authorization_state, "valid");
  assert.equal(saved.receipt.proof.name, undefined);
  assert.equal(saved.receipt.proof.value, undefined);
  await assert.rejects(repo.prepare(p, input.request_id, receipt));
  assert.deepEqual(await repo.read(p, input.request_id), saved);
});
