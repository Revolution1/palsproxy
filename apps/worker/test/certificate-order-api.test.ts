import type { Request as MiniflareRequest } from "miniflare";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, csr } from "./fixtures/certificate-task.ts";
const issuer = {
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_ID: "00000000-0000-4000-8000-000000000009",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "private-test-token-".repeat(4),
  CERTIFICATE_ISSUER_ACCOUNT_URL:
    "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: "a".repeat(64),
};

test("Workers order API binds URL resources, recovers lost receipts and advertises exact capabilities", async (t) => {
  let creates = 0,
    lookups = 0;
  let claim: any;
  const { f, machine, node, input, svc, p, hash, dns } = await fixture(
    t,
    true,
    {
      issuer,
      outboundService: async (request: MiniflareRequest) => {
        assert.equal(
          request.headers.get("authorization"),
          "Bearer " + issuer.CERTIFICATE_ISSUER_TOKEN,
        );
        const body = (await request.json()) as any;
        if (new URL(request.url).pathname.endsWith("/create")) {
          creates++;
          claim = body;
          return new Response("unknown", { status: 503 });
        }
        lookups++;
        assert.deepEqual(body, claim);
        return Response.json({
          issuer_origin: body.issuer_origin,
          issuer_id: body.issuer_id,
          claim_id: body.claim_id,
          request_id: body.request_id,
          csr_sha256: body.csr_sha256,
          account_url: body.account_url,
          account_key_sha256: body.account_key_sha256,
          state: "order_known",
          order_url:
            "https://acme-staging-v02.api.letsencrypt.org/acme/order/1",
        });
      },
    },
  );
  const task = await svc.create(p, machine, node.node_id, input);
  await svc.submitCSR(hash, await csr(task));
  const path = `/machines/${machine}/nodes/${node.node_id}/certificate-tasks/${input.request_id}/order`;
  assert.equal((await f.request(path + "/start", "owner", "POST")).status, 404);
  assert.equal(
    (
      await f.request(
        path.replace(node.node_id, crypto.randomUUID()) + "/start",
        "alice",
        "POST",
      )
    ).status,
    404,
  );
  assert.equal((await f.request(path + "/start", "", "POST")).status, 401);
  assert.equal(creates, 0);
  const started = await f.request(path + "/start", "alice", "POST");
  assert.equal(started.status, 200, await started.clone().text());
  assert.equal((await started.json()).state, "submitted");
  assert.equal(creates, 1);
  assert.equal(started.headers.get("cache-control"), "no-store");
  const key = await f.createKey("alice", ["machines:read", "dns:read"], {
    ...f.policy,
    machines: { existing_ids: [machine], allow_create: false },
    dns_connections: { existing_ids: [dns.id], allow_create: false },
  });
  const headers = { Authorization: "Bearer " + key.token };
  assert.equal(
    (await f.request(path + "/retry", "", "POST", undefined, headers)).status,
    403,
  );
  const recovered = await f.request(
    path + "/recover",
    "",
    "POST",
    undefined,
    headers,
  );
  assert.equal(recovered.status, 200, await recovered.clone().text());
  const result = await recovered.json();
  assert.equal(result.state, "order_known");
  assert.equal("claim_id" in result, false);
  assert.equal("csr_pem" in result, false);
  assert.equal(lookups, 1);
  assert.equal((await f.request(path + "/start", "alice", "POST")).status, 200);
  assert.equal(creates, 1);
  assert.deepEqual(await (await f.request(path, "alice")).json(), result);
  const doc = await (await f.request("/openapi.json", "alice")).json();
  const base =
    "/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/order";
  assert.deepEqual(doc.paths[base + "/recover"].post["x-required-scopes"], [
    "machines:read",
    "dns:read",
  ]);
  assert.deepEqual(doc.paths[base + "/start"].post["x-required-scopes"], [
    "machines:read",
    "machines:write",
    "dns:write",
  ]);
  assert.ok(doc.components.schemas.CertificateOrder);
  const caps = await (await f.request("/capabilities", "alice")).json();
  for (const id of [
    "getCertificateOrder",
    "startCertificateOrder",
    "recoverCertificateOrder",
    "retryCertificateOrder",
  ])
    assert.ok(caps.operations.some((op: any) => op.id === id));
});

test("unconfigured issuer fails without claiming or creating an order", async (t) => {
  const { f, machine, node, input, svc, p, hash } = await fixture(t, true);
  const task = await svc.create(p, machine, node.node_id, input);
  await svc.submitCSR(hash, await csr(task));
  const path = `/machines/${machine}/nodes/${node.node_id}/certificate-tasks/${input.request_id}/order`;
  assert.equal((await f.request(path + "/start", "alice", "POST")).status, 503);
  assert.equal((await f.request(path, "alice")).status, 404);
  assert.equal(
    (await f.db.prepare("SELECT count(*) AS n FROM certificate_orders").first())
      ?.n,
    0,
  );
});
