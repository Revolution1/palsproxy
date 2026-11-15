import { DNSConnectionsService } from "../src/services/dns-connections.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, csr } from "./fixtures/certificate-task.ts";
import { CertificateOrdersRepository } from "../src/repositories/certificate-orders.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
const origin = "https://acme-staging-v02.api.letsencrypt.org";
const account = {
  issuer_origin: "https://issuer.example.invalid",
  issuer_id: "00000000-0000-4000-8000-000000000009",
  account_url: origin + "/acme/acct/1",
  account_key_sha256: "a".repeat(64),
};
async function ready(t: Parameters<typeof fixture>[0]) {
  const all = await fixture(t);
  const { p, machine, node, input, svc, hash, f } = all;
  const task = await svc.create(p, machine, node.node_id, input);
  const raw = await csr(task);
  await svc.submitCSR(hash, raw);
  return { ...all, repo: new CertificateOrdersRepository(f.db), raw };
}

test("certificate order claims survive repository restart and allow one external submission only", async (t) => {
  const { repo, f, p, input, raw, svc, machine, node } = await ready(t);
  const [a, b] = await Promise.all([
    repo.prepare(p, input.request_id, account),
    repo.prepare(p, input.request_id, account),
  ]);
  assert.deepEqual(a, b);
  assert.equal(a.state, "prepared");
  await assert.rejects(
    f.db
      .prepare(
        "UPDATE certificate_orders SET state='order_known',claim_id=?,order_url=? WHERE request_id=?",
      )
      .bind(
        crypto.randomUUID(),
        origin + "/acme/order/skipped",
        input.request_id,
      )
      .run(),
  );
  assert.equal("csr_pem" in a, false);
  assert.equal("claim_id" in a, false);
  await assert.rejects(
    repo.prepare(p, input.request_id, {
      ...account,
      account_key_sha256: "b".repeat(64),
    }),
  );
  const outcomes = await Promise.allSettled([
    repo.claim(p, input.request_id),
    repo.claim(p, input.request_id),
  ]);
  const successful = outcomes.filter((x) => x.status === "fulfilled");
  assert.equal(successful.length, 1);
  const receipt = successful[0].value;
  assert.equal(receipt.csr_sha256, raw.csr_sha256);
  assert.equal(receipt.csr_pem, raw.csr_pem);
  const restarted = new CertificateOrdersRepository(f.db);
  assert.equal((await restarted.read(p, input.request_id)).state, "submitted");
  await restarted.prepare(p, input.request_id, account);
  await assert.rejects(restarted.claim(p, input.request_id));
  await assert.rejects(
    svc.repo.cancel(p, machine, node.node_id, input.request_id, 2),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    f.db
      .prepare("UPDATE certificate_tasks SET state='cancelled' WHERE id=?")
      .bind(input.request_id)
      .run(),
  );
  await assert.rejects(
    restarted.recordCreated(
      input.request_id,
      crypto.randomUUID(),
      origin + "/acme/order/1",
    ),
  );
  await restarted.recordCreated(
    input.request_id,
    receipt.claim_id,
    origin + "/acme/order/1",
  );
  const saved = await restarted.read(p, input.request_id);
  await restarted.recordCreated(
    input.request_id,
    receipt.claim_id,
    origin + "/acme/order/1",
  );
  assert.deepEqual(await restarted.read(p, input.request_id), saved);
  await assert.rejects(
    restarted.recordCreated(
      input.request_id,
      receipt.claim_id,
      origin + "/acme/order/2",
    ),
  );
  await assert.rejects(
    restarted.recordCreated(
      input.request_id,
      receipt.claim_id,
      "https://foreign.invalid/order/1",
    ),
  );
  await assert.rejects(
    f.db
      .prepare(
        "UPDATE certificate_orders SET state='prepared',claim_id=NULL,order_url=NULL WHERE request_id=?",
      )
      .bind(input.request_id)
      .run(),
  );
  await assert.rejects(
    f.db
      .prepare("DELETE FROM certificate_orders WHERE request_id=?")
      .bind(input.request_id)
      .run(),
  );
  assert.equal(saved.authorization_current, true);
});

test("unsubmitted orders can be cancelled and revoked DNS cannot claim a prepared order", async (t) => {
  const { repo, f, p, input, svc, machine, node, dns } = await ready(t);
  await repo.prepare(p, input.request_id, account);
  await new DNSConnectionsService(f.env, p).revoke(
    dns.id,
    1,
    "order-dns-revoke",
  );
  await assert.rejects(repo.claim(p, input.request_id));
  const row = await repo.read(p, input.request_id);
  assert.equal(row.state, "prepared");
  assert.equal(row.authorization_current, false);
  await svc.repo.cancel(p, machine, node.node_id, input.request_id, 2);
  await assert.rejects(repo.claim(p, input.request_id));
  assert.equal((await repo.read(p, input.request_id)).state, "prepared");
});

test("late original receipts are retained after revocation without restoring issuance authority", async (t) => {
  const { repo, f, p, input, dns } = await ready(t);
  await repo.prepare(p, input.request_id, account);
  const receipt = await repo.claim(p, input.request_id);
  await new DNSConnectionsService(f.env, p).revoke(
    dns.id,
    1,
    "order-dns-revoke",
  );
  await repo.recordCreated(
    input.request_id,
    receipt.claim_id,
    origin + "/acme/order/3",
  );
  const saved = await repo.read(p, input.request_id);
  assert.equal(saved.state, "order_known");
  assert.equal(saved.authorization_current, false);
  assert.equal("claim_id" in saved, false);
  await assert.rejects(repo.claim(p, input.request_id));
});

test("order preparation and reads enforce owner, both Key scopes and current grants", async (t) => {
  const { repo, f, p, input, machine, dns } = await ready(t);
  const owner: Principal = {
    ...p,
    id: f.ids.owner,
    role: "owner",
    hash: await digest(f.cookies.owner.split("=")[1]),
  };
  await assert.rejects(repo.prepare(owner, input.request_id, account));
  const key = await f.createKey(
    "alice",
    ["machines:read", "machines:write", "dns:read", "dns:write"],
    {
      ...f.policy,
      machines: { existing_ids: [machine], allow_create: false },
      dns_connections: { existing_ids: [], allow_create: false },
    },
  );
  const kp: Principal = {
    ...p,
    kind: "key",
    key_id: key.key.id,
    hash: await digest(key.token),
  };
  await assert.rejects(repo.prepare(kp, input.request_id, account));
  await repo.prepare(p, input.request_id, account);
  await assert.rejects(repo.read(owner, input.request_id));
  await assert.rejects(repo.read(kp, input.request_id));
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
  assert.equal((await repo.read(kp, input.request_id)).state, "prepared");
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["machines:read", "dns:read"]), key.key.id)
    .run();
  await assert.rejects(repo.claim(kp, input.request_id));
  assert.equal((await repo.read(p, input.request_id)).state, "prepared");
  await assert.rejects(
    repo.prepare(p, input.request_id, {
      ...account,
      account_url: "https://acme-v02.api.letsencrypt.org/acme/acct/1",
    }),
  );
});
