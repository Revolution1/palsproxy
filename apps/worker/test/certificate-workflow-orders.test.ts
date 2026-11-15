import test from "node:test";
import assert from "node:assert/strict";
import { fixture, csr } from "./fixtures/certificate-task.ts";
import { CertificateWorkflowsService } from "../src/services/certificate-workflows.ts";
import { CertificateOrderExecutionService } from "../src/services/certificate-order-execution.ts";
import { CertificateIssuer } from "./fixtures/external-issuer.ts";
import { CircleRepository } from "../src/repositories/circle.ts";
const settings = {
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "issuer-test-token-".repeat(4),
  CERTIFICATE_ISSUER_ACCOUNT_URL:
    "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
};
test("workflow order execution reuses issuer claims with exact task, lease and issuer boundaries", async (t) => {
  const x = await fixture(t),
    env = { ...x.f.env, ...settings },
    workflow = new CertificateWorkflowsService(env);
  const task = await workflow.start(
    x.p,
    x.machine,
    x.node.node_id,
    x.input,
    true,
  );
  await x.svc.submitCSR(x.hash, await csr(task));
  let calls = 0;
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    calls++;
    const input = JSON.parse(String(init?.body));
    return Response.json({
      issuer_origin: input.issuer_origin,
      issuer_id: input.issuer_id,
      claim_id: input.claim_id,
      request_id: input.request_id,
      csr_sha256: input.csr_sha256,
      account_url: input.account_url,
      account_key_sha256: input.account_key_sha256,
      state: "order_known",
      order_url: "https://acme-staging-v02.api.letsencrypt.org/acme/order/1",
    });
  }) as typeof fetch;
  const issuer = new CertificateIssuer(env, fetcher),
    a = (await workflow.repo.claim(x.input.request_id, issuer.binding()))!;
  assert.ok(a);
  await assert.rejects(
    new CircleRepository(env.DB).write(
      a as never,
      "source.update",
      x.input.request_id,
      [],
    ),
  );
  const drift = { ...env, CERTIFICATE_ISSUER_ID: crypto.randomUUID() };
  await assert.rejects(
    new CertificateOrderExecutionService(
      drift,
      new CertificateIssuer(drift, fetcher),
    ).start(a, x.input.request_id),
  );
  assert.equal(calls, 0);
  const service = new CertificateOrderExecutionService(env, issuer);
  await assert.rejects(
    service.execute(a, x.machine, x.node.node_id, crypto.randomUUID(), "start"),
  );
  assert.equal(calls, 0);
  await x.f.db
    .prepare("UPDATE sessions SET revoked_at=unixepoch() WHERE member_id=?")
    .bind(x.p.id)
    .run();
  const result = await service.execute(
    a,
    x.machine,
    x.node.node_id,
    x.input.request_id,
    "start",
  );
  assert.equal(result.state, "order_known");
  assert.equal(calls, 1);
  assert.equal("csr_pem" in result, false);
  assert.equal("claim_id" in result, false);
  await service.start(a, x.input.request_id);
  assert.equal(calls, 1);
  await workflow.repo.release(a, 1);
  await assert.rejects(service.start(a, x.input.request_id));
  assert.equal(calls, 1);
});
