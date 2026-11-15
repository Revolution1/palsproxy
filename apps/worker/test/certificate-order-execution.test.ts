import test from "node:test";
import assert from "node:assert/strict";
import { fixture, csr } from "./fixtures/certificate-task.ts";
import { CertificateOrderExecutionService } from "../src/services/certificate-order-execution.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
import { DNSConnectionsService } from "../src/services/dns-connections.ts";
const settings = {
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
  CERTIFICATE_ISSUER_ACCOUNT_URL:
    "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
};
async function ready(t: Parameters<typeof fixture>[0]) {
  const data = await fixture(t);
  const task = await data.svc.create(
    data.p,
    data.machine,
    data.node.node_id,
    data.input,
  );
  await data.svc.submitCSR(data.hash, await csr(task));
  return { ...data, env: { ...data.f.env, ...settings } };
}
function receipt(input: any) {
  return {
    issuer_origin: input.issuer_origin,
    issuer_id: input.issuer_id,
    claim_id: input.claim_id,
    request_id: input.request_id,
    csr_sha256: input.csr_sha256,
    account_url: input.account_url,
    account_key_sha256: input.account_key_sha256,
    state: "order_known",
    order_url: "https://acme-staging-v02.api.letsencrypt.org/acme/order/1",
  };
}

test("dispatch claims once, persists matching receipt and returns only the safe projection", async (t) => {
  const { env, p, input } = await ready(t);
  let calls = 0;
  const issuer = new CertificateIssuer(env, (async (url, init) => {
    if (String(url).endsWith("/lookup")) return new Response(null, { status: 404 });
    calls++;
    assert.equal(String(url), settings.CERTIFICATE_ISSUER_ORIGIN + "/v1/orders/create");
    return Response.json(receipt(JSON.parse(String(init?.body))));
  }) as typeof fetch);
  const service = new CertificateOrderExecutionService(env, issuer);
  const results = await Promise.allSettled([
    service.start(p, input.request_id),
    service.start(p, input.request_id),
  ]);
  assert.ok(results.some((x) => x.status === "fulfilled"));
  assert.equal(calls, 1);
  const result = await service.start(p, input.request_id);
  assert.equal(result.state, "order_known");
  assert.equal(calls, 1);
  assert.equal("claim_id" in result, false);
  assert.equal("csr_pem" in result, false);
  assert.equal(result.issuer_id, settings.CERTIFICATE_ISSUER_ID);
  await assert.rejects(
    service.repo.prepare(p, input.request_id, {
      ...issuer.binding(),
      issuer_id: crypto.randomUUID(),
    }),
  );
});

test("lost dispatch response recovers the original receipt after DNS revocation without creating again", async (t) => {
  const { env, p, input, dns, f } = await ready(t);
  let original: any;
  const methods: string[] = [];
  const issuer = new CertificateIssuer(env, (async (url, init) => {
    const body = JSON.parse(String(init?.body));
    methods.push(String(url).split("/").at(-1)!);
    if (methods.length === 1) {
      original = body;
      throw new Error("lost after execution");
    }
    assert.deepEqual(body, original);
    return Response.json(receipt(body));
  }) as typeof fetch);
  const first = new CertificateOrderExecutionService(env, issuer);
  assert.equal((await first.start(p, input.request_id)).state, "submitted");
  await new DNSConnectionsService(f.env, p).revoke(
    dns.id,
    1,
    "order-recovery-revoke",
  );
  const restarted = new CertificateOrderExecutionService(env, issuer);
  await assert.rejects(restarted.retry(p, input.request_id), {
    code: "revision_conflict",
  });
  const result = await restarted.recover(p, input.request_id);
  assert.equal(result.state, "order_known");
  assert.equal(result.authorization_current, false);
  assert.deepEqual(methods, ["create", "lookup"]);
});

test("explicit retry keeps original claim and cannot change issuer or account configuration", async (t) => {
  const { env, p, input } = await ready(t);
  let original: any;
  let calls = 0;
  const fetcher = (async (_url, init) => {
    calls++;
    const body = JSON.parse(String(init?.body));
    if (calls === 1) {
      original = body;
      throw new Error("not delivered");
    }
    assert.deepEqual(body, original);
    return Response.json(receipt(body));
  }) as typeof fetch;
  const service = new CertificateOrderExecutionService(
    env,
    new CertificateIssuer(env, fetcher),
  );
  assert.equal((await service.start(p, input.request_id)).state, "submitted");
  for (const change of [
    { CERTIFICATE_ISSUER_ORIGIN: "https://another-issuer.example.invalid" },
    { CERTIFICATE_ISSUER_ID: crypto.randomUUID() },
    { CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "b".repeat(64) },
  ]) {
    const changed = { ...env, ...change };
    const next = new CertificateOrderExecutionService(
      changed,
      new CertificateIssuer(changed, fetcher),
    );
    await assert.rejects(next.recover(p, input.request_id), {
      code: "revision_conflict",
    });
    await assert.rejects(next.retry(p, input.request_id), {
      code: "revision_conflict",
    });
  }
  assert.equal(calls, 1);
  const rotated = {
    ...env,
    CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "rotated-secret-".repeat(4),
  };
  assert.equal(
    (
      await new CertificateOrderExecutionService(
        rotated,
        new CertificateIssuer(rotated, fetcher),
      ).retry(p, input.request_id)
    ).state,
    "order_known",
  );
  assert.equal(calls, 2);
});

test("authority revoked during dispatch preserves the factual receipt but cannot authorize continuation", async (t) => {
  const { env, p, input, dns, f } = await ready(t);
  let calls = 0;
  const issuer = new CertificateIssuer(env, (async (_url, init) => {
    calls++;
    await new DNSConnectionsService(f.env, p).revoke(
      dns.id,
      1,
      "order-inflight-revoke",
    );
    return Response.json(receipt(JSON.parse(String(init?.body))));
  }) as typeof fetch);
  const service = new CertificateOrderExecutionService(env, issuer);
  const result = await service.start(p, input.request_id);
  assert.equal(result.state, "order_known");
  assert.equal(result.authorization_current, false);
  await assert.rejects(service.retry(p, input.request_id), {
    code: "revision_conflict",
  });
  assert.equal(calls, 1);
});

test("write-scoped automation receives its successful receipt without a DNS read grant", async (t) => {
  const { env, p, input, f, machine, dns } = await ready(t);
  const { digest } = await import("../src/services/setup.ts");
  const key = await f.createKey("alice", ["machines:read", "machines:write", "dns:write"], {
    ...f.policy,
    machines: { existing_ids: [machine], allow_create: false },
    dns_connections: { existing_ids: [dns.id], allow_create: false },
  });
  const principal = { ...p, kind: "key" as const, key_id: key.key.id, hash: await digest(key.token) };
  const service = new CertificateOrderExecutionService(env, new CertificateIssuer(env, (async (_url, init) => Response.json(receipt(JSON.parse(String(init?.body))))) as typeof fetch));
  assert.equal((await service.start(principal, input.request_id)).state, "order_known");
  assert.equal((await service.retry(principal, input.request_id)).state, "order_known");
  await assert.rejects(service.recover(principal, input.request_id));
});
