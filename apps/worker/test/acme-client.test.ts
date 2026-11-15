import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, importJWK, flattenedVerify, base64url } from "jose";
import { AcmeClient, AcmeClientError } from "../src/adapters/acme-client.ts";

const origin = "https://acme-staging-v02.api.letsencrypt.org";
const account = origin + "/acme/acct/1", name = "node.example.test";
const nonce = "abcdefghijklmnopqrstuv0123456789";
const order = {
  status: "pending", identifiers: [{ type: "dns", value: name }],
  authorizations: [origin + "/acme/authz/1"], finalize: origin + "/acme/finalize/1",
};
async function fixture(handler?: (url: string, payload: any, headers: any) => Response | Promise<Response>) {
  const pair = await generateKeyPair("ES256", { extractable: true });
  const raw = await exportJWK(pair.privateKey);
  const key = { kty: raw.kty, crv: raw.crv, x: raw.x, y: raw.y, d: raw.d };
  const calls: Array<{ url: string; method: string; payload?: unknown }> = [];
  let nonceCount = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    assert.equal(init?.redirect, "manual");
    if (url.endsWith("/directory")) {
      calls.push({ url, method: "GET" });
      return Response.json({ newNonce: origin + "/nonce", newAccount: origin + "/new-account", newOrder: origin + "/new-order" });
    }
    if (url.endsWith("/nonce")) {
      assert.equal(init?.method, "HEAD");
      calls.push({ url, method: "HEAD" });
      return new Response(null, { headers: { "Replay-Nonce": nonce + (++nonceCount) } });
    }
    const signed = JSON.parse(String(init?.body));
    const verified = await flattenedVerify(signed, pair.publicKey, { algorithms: ["ES256"] });
    assert.equal(verified.protectedHeader?.url, url);
    assert.equal(verified.protectedHeader?.nonce, nonce + nonceCount);
    const payload = verified.payload.length ? JSON.parse(new TextDecoder().decode(verified.payload)) : undefined;
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("content-type"), "application/jose+json");
    calls.push({ url, method: "POST", payload });
    if (handler) return handler(url, payload, verified.protectedHeader);
    assert.equal(url, origin + "/new-account");
    assert.deepEqual(payload, { onlyReturnExisting: true });
    assert.equal(verified.protectedHeader?.kid, undefined);
    assert.equal("d" in verified.protectedHeader!.jwk!, false);
    return Response.json({ status: "valid" }, { headers: { location: account } });
  };
  return { key, calls, client: await AcmeClient.fromKey("staging", key, fetcher) };
}

test("native ACME validates same-key account without registration or terms acceptance", async () => {
  const f = await fixture();
  const result = await f.client.existingAccount();
  assert.equal(result.account_url, account);
  assert.match(result.account_key_sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(await f.client.verifyAccount(result), result);
  const count = f.calls.length;
  await assert.rejects(f.client.verifyAccount({ ...result, account_key_sha256: "0".repeat(64) }), AcmeClientError);
  assert.equal(f.calls.length, count);
  await assert.rejects(f.client.verifyAccount({ ...result, account_url: origin + "/acme/acct/other" }), AcmeClientError);
});

test("native ACME signs one order write, empty POST-as-GET and exact DNS-01 value", async () => {
  const f = await fixture((url, payload, headers) => {
    assert.equal(headers.kid, account);
    assert.equal(headers.jwk, undefined);
    if (url.endsWith("new-order")) {
      assert.deepEqual(payload, { identifiers: [{ type: "dns", value: name }] });
      return Response.json(order, { status: 201, headers: { location: origin + "/acme/order/1" } });
    }
    assert.equal(payload, undefined);
    if (url.includes("/authz/")) return Response.json({
      status: "pending", identifier: order.identifiers[0], challenges: [{
        type: "dns-01", url: origin + "/acme/chall/1", status: "pending", token: nonce,
      }],
    });
    return Response.json(order);
  });
  const created = await f.client.createOrder(account, name);
  assert.deepEqual(await f.client.readOrder(account, created.url, name), order);
  const auth = await f.client.authorization(account, order.authorizations[0], name);
  const expected = base64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce + "." + f.client.thumbprint))));
  assert.equal(auth.txtValue, expected);
  assert.equal(f.calls.filter(c => c.url.endsWith("new-order")).length, 1);
});

test("native ACME separates challenge acceptance, public CSR finalization and certificate reads", async () => {
  const csr = new Uint8Array([1, 2, 3, 4]);
  const f = await fixture((url, payload) => {
    if (url.includes("/chall/")) {
      assert.deepEqual(payload, {});
      return Response.json({ type: "dns-01", url, status: "processing" });
    }
    if (url.includes("/finalize/")) {
      assert.deepEqual(payload, { csr: base64url.encode(csr) });
      return Response.json({ ...order, status: "processing" });
    }
    assert.equal(payload, undefined);
    return new Response("public certificate bytes", { headers: { "content-type": "application/pem-certificate-chain" } });
  });
  assert.equal((await f.client.acceptChallenge(account, origin + "/acme/chall/1")).status, "processing");
  assert.equal((await f.client.finalize(account, order.finalize, csr, name)).status, "processing");
  assert.equal(await f.client.certificate(account, origin + "/acme/cert/1"), "public certificate bytes");
});

test("native ACME rejects cross-environment, noncanonical and credential URLs before IO", async () => {
  const f = await fixture();
  for (const bad of ["https://evil.test/acme/order/1", account.replace("staging-", ""), account + "?x=1", account + "#x", account.replace("https://", "http://"), "https://u:p@acme-staging-v02.api.letsencrypt.org/acme/acct/1"]) {
    await assert.rejects(f.client.readOrder(account, bad, name), AcmeClientError);
    await assert.rejects(f.client.readOrder(bad, origin + "/acme/order/1", name), AcmeClientError);
  }
  assert.equal(f.calls.length, 0);
  await assert.rejects(f.client.createOrder(account, "*.example.test"), AcmeClientError);
  assert.equal(f.calls.length, 0);
});

test("native ACME never automatically retries badNonce, rate limits, unknown writes or redirects", async () => {
  for (const status of [400, 429, 500, 307]) {
    const f = await fixture(() => Response.json({ type: "urn:ietf:params:acme:error:badNonce", detail: "PRIVATE-REMOTE-DETAIL" }, { status, headers: { location: "https://evil.test/", "replay-nonce": nonce } }));
    await assert.rejects(f.client.createOrder(account, name), error => error instanceof AcmeClientError && !error.message.includes("PRIVATE"));
    assert.equal(f.calls.filter(c => c.method === "POST").length, 1);
  }
  const f = await fixture(() => { throw new Error("PRIVATE-NETWORK-DETAIL"); });
  await assert.rejects(f.client.createOrder(account, name), AcmeClientError);
  assert.equal(f.calls.filter(c => c.method === "POST").length, 1);
});

test("native ACME rejects mismatched identifiers and CA-linked URLs", async () => {
  for (const change of [
    { identifiers: [{ type: "dns", value: "other.example.test" }] },
    { identifiers: [...order.identifiers, ...order.identifiers] },
    { finalize: "https://evil.test/finalize" },
    { authorizations: [origin.replace("staging-", "") + "/authz/1"] },
    { certificate: "https://evil.test/cert" },
  ]) {
    const f = await fixture(() => Response.json({ ...order, ...change }));
    await assert.rejects(f.client.readOrder(account, origin + "/acme/order/1", name), AcmeClientError);
  }
  for (const change of [{ wildcard: true }, { identifier: { type: "dns", value: "other.example.test" } }, { challenges: [] }]) {
    const f = await fixture(() => Response.json({ status: "pending", identifier: order.identifiers[0], challenges: [{ type: "dns-01", url: origin + "/chall/1", status: "pending", token: nonce }], ...change }));
    await assert.rejects(f.client.authorization(account, order.authorizations[0], name), AcmeClientError);
  }
});

test("native ACME bounds responses and cancels oversized streams without logging content", async () => {
  let cancelled = 0;
  const f = await fixture(() => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(32769)); },
    cancel() { cancelled++; },
  })));
  await assert.rejects(f.client.readOrder(account, origin + "/acme/order/1", name), AcmeClientError);
  assert.equal(cancelled, 1);
  const aborted = new AbortController(); aborted.abort();
  const count = f.calls.length;
  await assert.rejects(f.client.directory(aborted.signal), AcmeClientError);
  assert.equal(f.calls.length, count);
});

test("native ACME rejects inconsistent, extra-field and wrong-curve private keys locally", async () => {
  const f = await fixture(), other = await fixture();
  for (const key of [{ ...f.key, d: other.key.d }, { ...f.key, crv: "P-384" }, { ...f.key, private_key: "secret" }, { ...f.key, d: undefined }]) {
    await assert.rejects(AcmeClient.fromKey("staging", key), AcmeClientError);
  }
  await assert.rejects(AcmeClient.fromKey("unknown" as any, f.key), AcmeClientError);
  const pub = await importJWK({ kty: f.key.kty, crv: f.key.crv, x: f.key.x, y: f.key.y }, "ES256");
  assert.equal((pub as CryptoKey).type, "public");
});

test("native ACME refuses malicious directory and invalid nonce before signed requests", async () => {
  const f = await fixture();
  for (const badDirectory of [true, false]) {
    let signed = 0;
    const client = await AcmeClient.fromKey("staging", f.key, async (input, init) => {
      if (init?.method === "POST") signed++;
      if (String(input).endsWith("/directory")) return Response.json({
        newNonce: badDirectory ? "https://evil.test/nonce" : origin + "/nonce",
        newAccount: origin + "/account", newOrder: origin + "/order",
      });
      return new Response(null, { headers: { "Replay-Nonce": "bad nonce" } });
    });
    await assert.rejects(client.existingAccount(), AcmeClientError);
    assert.equal(signed, 0);
  }
});

test("native ACME tolerates tokenless alternate challenges but strictly validates selected DNS-01", async () => {
  for (const token of [nonce, undefined, "short", 42]) {
    const f = await fixture(() => Response.json({
      status: "pending", identifier: order.identifiers[0], challenges: [
        { type: "dns-persist-01", url: origin + "/chall/persist", status: "pending", "issuer-domain-names": ["letsencrypt.org"] },
        { type: "dns-01", url: origin + "/chall/dns", status: "pending", ...(token === undefined ? {} : { token }) },
      ],
    }));
    if (token === nonce) {
      const auth = await f.client.authorization(account, order.authorizations[0], name);
      assert.equal(auth.dns?.token, nonce);
      assert.match(auth.txtValue!, /^[A-Za-z0-9_-]{43}$/);
    } else await assert.rejects(f.client.authorization(account, order.authorizations[0], name), AcmeClientError);
  }
});

test("native ACME reuses validated public directory endpoints but fetches a fresh nonce for each signed request", async () => {
  const f = await fixture(() => Response.json(order));
  const first = await f.client.directory();
  first.newNonce = "https://evil.test/nonce";
  await f.client.readOrder(account, origin + "/acme/order/1", name);
  await f.client.readOrder(account, origin + "/acme/order/1", name);
  assert.equal(f.calls.filter(c => c.url.endsWith("/directory")).length, 1);
  assert.equal(f.calls.filter(c => c.method === "HEAD").length, 2);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.client.directory(controller.signal));
  assert.equal(f.calls.filter(c => c.method === "POST").length, 2);
});
