import test from "node:test";
import assert from "node:assert/strict";
import {
  CertificateIssuer,
  CertificateIssuerError,
} from "./fixtures/external-issuer.ts";
const input = {
  issuer_origin: "https://issuer.example.invalid",
  issuer_id: "00000000-0000-4000-8000-000000000009",
  request_id: "00000000-0000-4000-8000-000000000001",
  machine_id: "00000000-0000-4000-8000-000000000002",
  node_id: "00000000-0000-4000-8000-000000000003",
  node_revision: 1,
  server_name: "node.example.invalid",
  csr_pem:
    "-----BEGIN CERTIFICATE REQUEST-----\nYWJj\n-----END CERTIFICATE REQUEST-----",
  csr_sha256: "a".repeat(64),
  claim_id: "00000000-0000-4000-8000-000000000004",
  account_url: "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
  account_key_sha256: "b".repeat(64),
};
const env = {
  CERTIFICATE_ISSUER_ID: input.issuer_id,
  CERTIFICATE_ISSUER_ACCOUNT_URL: input.account_url,
  CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256: input.account_key_sha256,
  CERTIFICATE_ISSUER_ORIGIN: "https://issuer.example.invalid",
  CERTIFICATE_ISSUER_MODE: "external-test", CERTIFICATE_ISSUER_TOKEN: "test-issuer-token-".repeat(4),
};
const receipt = {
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

test("issuer adapter binds original claim, uses dedicated service and sends once", async () => {
  let calls = 0;
  const issuer = new CertificateIssuer(env, (async (url, init) => {
    calls++;
    assert.equal(
      String(url),
      env.CERTIFICATE_ISSUER_ORIGIN + "/v1/orders/create",
    );
    assert.equal(init?.redirect, "manual");
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      "Bearer " + env.CERTIFICATE_ISSUER_TOKEN,
    );
    assert.deepEqual(JSON.parse(String(init?.body)), input);
    return Response.json(receipt);
  }) as typeof fetch);
  assert.deepEqual(await issuer.request("create", input), receipt);
  assert.equal(calls, 1);
  const unknown = { ...receipt, state: "submitted" };
  delete (unknown as Partial<typeof receipt>).order_url;
  let lookups = 0;
  const recovery = new CertificateIssuer(env, (async (url) => {
    lookups++;
    assert.equal(String(url).endsWith("/v1/orders/lookup"), true);
    return Response.json(unknown);
  }) as typeof fetch);
  assert.deepEqual(await recovery.request("lookup", input), unknown);
  assert.equal(lookups, 1);
});
test("issuer adapter rejects redirects, wrong bindings, unsafe URLs and oversized receipts without retry", async () => {
  const replies = [
    () =>
      new Response(null, {
        status: 307,
        headers: { Location: "https://foreign.invalid" },
      }),
    () => new Response("private CA credential", { status: 503 }),
    () => Response.json({ ...receipt, claim_id: crypto.randomUUID() }),
    () => Response.json({ ...receipt, csr_sha256: "c".repeat(64) }),
    () => Response.json({ ...receipt, account_key_sha256: "c".repeat(64) }),
    () =>
      Response.json({
        ...receipt,
        order_url: "https://foreign.invalid/order/1",
      }),
    () => Response.json({ ...receipt, state: "submitted" }),
    () => Response.json({ ...receipt, extra: "private marker" }),
    () => new Response(" ".repeat(8193)),
  ];
  for (const reply of replies) {
    let calls = 0;
    const issuer = new CertificateIssuer(env, (async () => {
      calls++;
      return reply();
    }) as typeof fetch);
    await assert.rejects(
      issuer.request("create", input),
      (error) =>
        error instanceof CertificateIssuerError &&
        !error.message.includes("private"),
    );
    assert.equal(calls, 1);
  }
  for (const origin of [
    "http://127.0.0.1:9791",
    "https://issuer.example.invalid/path",
    "https://user:pass@issuer.example.invalid",
    "https://issuer.example.invalid/?q=secret",
  ]) {
    const issuer = new CertificateIssuer(
      { ...env, CERTIFICATE_ISSUER_ORIGIN: origin },
      (async () => {
        assert.fail("unsafe config reached fetch");
      }) as typeof fetch,
    );
    await assert.rejects(
      issuer.request("create", input),
      CertificateIssuerError,
    );
  }
  const cancelled = new AbortController();
  cancelled.abort();
  const issuer = new CertificateIssuer(env, (async () => {
    assert.fail("cancelled call reached fetch");
  }) as typeof fetch);
  await assert.rejects(
    issuer.request("create", input, cancelled.signal),
    CertificateIssuerError,
  );
});

test("DNS observations bind the retained order, full node intent and exact challenge name", async () => {
  const proof = {
    request_id: input.request_id,
    machine_id: input.machine_id,
    node_id: input.node_id,
    node_revision: input.node_revision,
    server_name: input.server_name,
    order_url: receipt.order_url,
    authorization_url:
      "https://acme-staging-v02.api.letsencrypt.org/acme/authz/1",
    authorization_state: "pending",
    challenge_url: "https://acme-staging-v02.api.letsencrypt.org/acme/chall/1",
    challenge_state: "pending",
    name: "_acme-challenge." + input.server_name,
    value: "a".repeat(43),
  };
  const fetcher = (value: unknown) =>
    (async (url: any) => {
      assert.equal(
        String(url),
        env.CERTIFICATE_ISSUER_ORIGIN + "/v1/orders/dns",
      );
      return Response.json(value);
    }) as typeof fetch;
  const observed = { ...receipt, proof };
  assert.deepEqual(
    await new CertificateIssuer(env, fetcher(observed)).dns(
      input,
      receipt.order_url,
    ),
    observed,
  );
  for (const change of [
    { node_revision: 2 },
    { machine_id: crypto.randomUUID() },
    { node_id: crypto.randomUUID() },
    { request_id: crypto.randomUUID() },
    { server_name: "other.example.invalid" },
    { name: "_acme-challenge.other.example.invalid" },
    { value: "short" },
    { authorization_state: "valid" },
    { order_url: receipt.order_url + "2" },
    { challenge_url: "https://foreign.invalid/challenge" },
  ])
    await assert.rejects(
      new CertificateIssuer(
        env,
        fetcher({ ...observed, proof: { ...proof, ...change } }),
      ).dns(input, receipt.order_url),
      CertificateIssuerError,
    );
  await assert.rejects(
    new CertificateIssuer(env, fetcher(observed)).dns(
      input,
      receipt.order_url + "2",
    ),
    CertificateIssuerError,
  );
  const { challenge_url, challenge_state, name, value, ...valid } = proof;
  const accepted = {
    ...receipt,
    proof: { ...valid, authorization_state: "valid" },
  };
  assert.deepEqual(
    await new CertificateIssuer(env, fetcher(accepted)).dns(
      input,
      receipt.order_url,
    ),
    accepted,
  );
});

test("public TXT observation stays bound to the original proof and cannot use stale or future evidence", async () => {
  const proof = {
    request_id: input.request_id,
    machine_id: input.machine_id,
    node_id: input.node_id,
    node_revision: input.node_revision,
    server_name: input.server_name,
    order_url: receipt.order_url,
    authorization_url:
      "https://acme-staging-v02.api.letsencrypt.org/acme/authz/1",
    authorization_state: "pending",
    challenge_url: "https://acme-staging-v02.api.letsencrypt.org/acme/chall/1",
    challenge_state: "pending",
    name: "_acme-challenge." + input.server_name,
    value: "a".repeat(43),
  };
  const now = Math.floor(Date.now() / 1000);
  const result = {
    ...receipt,
    proof,
    visibility: {
      state: "visible",
      observed_at: now,
      ttl: 60,
      dnssec_verified: false,
    },
  };
  const adapter = (data: unknown) =>
    new CertificateIssuer(env, (async (url) => {
      assert.equal(
        String(url),
        env.CERTIFICATE_ISSUER_ORIGIN + "/v1/orders/dns-visibility",
      );
      return Response.json(data);
    }) as typeof fetch);
  assert.deepEqual(
    await adapter(result).visibility(input, receipt.order_url),
    result,
  );
  for (const change of [
    { observed_at: now - 120 },
    { observed_at: now + 120 },
    { ttl: -1 },
    { state: "not_required", ttl: 0 },
    { state: "missing" },
  ])
    await assert.rejects(
      adapter({
        ...result,
        visibility: { ...result.visibility, ...change },
      }).visibility(input, receipt.order_url),
    );
  await assert.rejects(
    adapter({ ...result, proof: { ...proof, node_revision: 2 } }).visibility(
      input,
      receipt.order_url,
    ),
    CertificateIssuerError,
  );
  await assert.rejects(
    adapter(result).visibility(input, receipt.order_url + "2"),
    CertificateIssuerError,
  );
  for (const state of ["missing", "alias", "unavailable"]) {
    const observed = {
      ...result,
      visibility: { ...result.visibility, state, ttl: 0 },
    };
    assert.deepEqual(
      await adapter(observed).visibility(input, receipt.order_url),
      observed,
    );
  }
});

test("challenge transport keeps original proof and distinguishes acceptance from final authorization", async () => {
  const proof = {
    request_id: input.request_id,
    machine_id: input.machine_id,
    node_id: input.node_id,
    node_revision: input.node_revision,
    server_name: input.server_name,
    order_url: receipt.order_url,
    authorization_url:
      "https://acme-staging-v02.api.letsencrypt.org/acme/authz/1",
    authorization_state: "pending",
    challenge_url: "https://acme-staging-v02.api.letsencrypt.org/acme/chall/1",
    challenge_state: "pending",
    name: "_acme-challenge." + input.server_name,
    value: "a".repeat(43),
  };
  const claim = { ...input, proof };
  let calls = 0;
  const result = { ...receipt, proof, acceptance_state: "submitted" };
  const adapter = (data: unknown) =>
    new CertificateIssuer(env, (async (url, init) => {
      calls++;
      assert.ok(
        ["/v1/orders/challenge-accept", "/v1/orders/challenge-lookup"].includes(
          new URL(String(url)).pathname,
        ),
      );
      assert.deepEqual(JSON.parse(String(init?.body)), claim);
      return Response.json(data);
    }) as typeof fetch);
  for (const acceptance_state of [
    "submitted",
    "pending",
    "processing",
    "valid",
  ]) {
    const value = { ...result, acceptance_state };
    assert.deepEqual(await adapter(value).challenge("accept", claim), value);
    assert.deepEqual(await adapter(value).challenge("lookup", claim), value);
  }
  for (const changed of [
    { ...result, acceptance_state: "issued" },
    { ...result, claim_id: crypto.randomUUID() },
    { ...result, proof: { ...proof, value: "b".repeat(43) } },
    {
      ...result,
      proof: { ...proof, challenge_url: proof.challenge_url + "2" },
    },
    { ...result, proof: { ...proof, node_revision: 2 } },
  ])
    await assert.rejects(
      adapter(changed).challenge("accept", claim),
      CertificateIssuerError,
    );
  const before = calls;
  await assert.rejects(
    adapter(result).challenge("accept", {
      ...claim,
      proof: { ...proof, node_id: crypto.randomUUID() },
    }),
    CertificateIssuerError,
  );
  assert.equal(calls, before);
});

test("authorization observations require consistent terminal evidence and exact original identity", async () => {
  const now = Math.floor(Date.now() / 1000);
  const observation = {
    request_id: input.request_id,
    machine_id: input.machine_id,
    node_id: input.node_id,
    node_revision: input.node_revision,
    server_name: input.server_name,
    order_url: receipt.order_url,
    authorization_url:
      "https://acme-staging-v02.api.letsencrypt.org/acme/authz/1",
    order_state: "pending",
    authorization_state: "invalid",
    observed_at: now,
    state: "failed",
    reason: "authorization_invalid",
  };
  const result = { ...receipt, authorization: observation };
  const adapter = (value: unknown) =>
    new CertificateIssuer(env, (async (url) => {
      assert.equal(
        String(url),
        env.CERTIFICATE_ISSUER_ORIGIN + "/v1/orders/authorization",
      );
      return Response.json(value);
    }) as typeof fetch);
  assert.deepEqual(
    await adapter(result).authorization(input, receipt.order_url),
    result,
  );
  for (const change of [
    { authorization_state: "pending" },
    { reason: "order_invalid" },
    { state: "valid" },
    { node_id: crypto.randomUUID() },
    { observed_at: now - 120 },
    { observed_at: now + 120 },
    { order_url: receipt.order_url + "2" },
  ])
    await assert.rejects(
      adapter({
        ...result,
        authorization: { ...observation, ...change },
      }).authorization(input, receipt.order_url),
    );
  const expired = {
    ...result,
    authorization: {
      ...observation,
      authorization_state: "pending",
      authorization_expires_at: now - 1,
      reason: "authorization_expired",
    },
  };
  assert.deepEqual(
    await adapter(expired).authorization(input, receipt.order_url),
    expired,
  );
  await assert.rejects(
    adapter({
      ...expired,
      authorization: {
        ...expired.authorization,
        authorization_expires_at: now + 60,
      },
    }).authorization(input, receipt.order_url),
  );
});

test("issuance transport binds certificate identity and keeps submitted separate from issued", async () => {
  const cert = {
    request_id: input.request_id,
    machine_id: input.machine_id,
    node_id: input.node_id,
    node_revision: input.node_revision,
    server_name: input.server_name,
    csr_sha256: input.csr_sha256,
    order_url: receipt.order_url,
    certificate_url: "https://acme-staging-v02.api.letsencrypt.org/acme/cert/1",
    chain_pem: "-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n",
    fingerprint_sha256: "c".repeat(64),
    not_before: "2026-11-05T00:00:00Z",
    not_after: "2026-12-05T00:00:00Z",
  };
  let calls = 0;
  let response: unknown = {
    ...receipt,
    issuance_state: "issued",
    certificate: cert,
  };
  const adapter = new CertificateIssuer(env, (async (url, init) => {
    calls++;
    assert.ok(
      String(url).endsWith("/issue") ||
        String(url).endsWith("/issue-lookup") ||
        String(url).endsWith("/issue-recover"),
    );
    assert.equal(init?.redirect, "manual");
    assert.deepEqual(JSON.parse(String(init?.body)), input);
    return Response.json(response);
  }) as typeof fetch);
  for (const op of ["issue", "issue-lookup", "issue-recover"] as const) {
    assert.equal(
      (await adapter.issuance(op, input, receipt.order_url)).issuance_state,
      "issued",
    );
  }
  assert.equal(calls, 3);
  response = { ...receipt, issuance_state: "submitted" };
  assert.equal(
    (await adapter.issuance("issue", input, receipt.order_url)).certificate,
    undefined,
  );
  for (const change of [
    { node_revision: 2 },
    { csr_sha256: "d".repeat(64) },
    { server_name: "other.example.invalid" },
    { order_url: receipt.order_url + "2" },
    { certificate_url: "https://untrusted.invalid/cert" },
    { chain_pem: cert.chain_pem + "private trailing data" },
    { not_after: cert.not_before },
  ]) {
    response = {
      ...receipt,
      issuance_state: "issued",
      certificate: { ...cert, ...change },
    };
    await assert.rejects(
      adapter.issuance("issue-recover", input, receipt.order_url),
    );
  }
  for (const invalid of [
    { ...receipt, issuance_state: "issued" },
    { ...receipt, issuance_state: "submitted", certificate: cert },
  ]) {
    response = invalid;
    await assert.rejects(
      adapter.issuance("issue-lookup", input, receipt.order_url),
    );
  }
  response = { ...receipt, issuance_state: "issued", certificate: cert };
  await assert.rejects(
    adapter.issuance("issue-lookup", input, receipt.order_url + "different"),
  );
  response = {
    ...receipt,
    issuance_state: "issued",
    certificate: { ...cert, chain_pem: "x".repeat(2 * 1024 * 1024) },
  };
  const before = calls;
  await assert.rejects(adapter.issuance("issue", input, receipt.order_url));
  assert.equal(calls, before + 1);
});
