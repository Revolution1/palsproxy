import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { generateKeyPair, exportJWK, flattenedVerify } from "jose";

test("native ACME account/order requests run in workerd without Node compatibility or external issuer", async (t) => {
  const origin = "https://acme-staging-v02.api.letsencrypt.org";
  const account = origin + "/acme/acct/1";
  const pair = await generateKeyPair("ES256", { extractable: true });
  const raw = await exportJWK(pair.privateKey);
  const key = { kty: raw.kty, crv: raw.crv, x: raw.x, y: raw.y, d: raw.d };
  const order = { status: "pending", identifiers: [{ type: "dns", value: "node.example.test" }], authorizations: [origin + "/acme/authz/1"], finalize: origin + "/acme/finalize/1" };
  const bundle = await build({
    bundle: true, format: "esm", platform: "browser", conditions: ["workerd"], write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)),
      contents: `import {AcmeClient} from './acme-client.ts';
export default {async fetch(request,env) {
 const client = await AcmeClient.fromKey('staging', JSON.parse(env.ACCOUNT_KEY));
 const account = await client.existingAccount();
 const created = await client.createOrder(account.account_url, 'node.example.test');
 const observed = await client.readOrder(account.account_url, created.url, 'node.example.test');
 return Response.json({account,created,observed});
}};`,
    },
  });
  const signedURLs: string[] = [];
  const nonce = "abcdefghijklmnopqrstuv0123456789";
  let nonces = 0;
  const mf = createTestWorker({
    modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-08-06",
    bindings: { ACCOUNT_KEY: JSON.stringify(key) },
    outboundService: async (request: Request) => {
      const url = new URL(request.url);
      assert.equal(url.origin, origin);
      if (url.pathname === "/directory") return Response.json({ newNonce: origin + "/nonce", newAccount: origin + "/new-account", newOrder: origin + "/new-order" });
      if (url.pathname === "/nonce") {
        assert.equal(request.method, "HEAD");
        return new Response(null, { headers: { "Replay-Nonce": nonce + (++nonces) } });
      }
      signedURLs.push(request.url);
      const verified = await flattenedVerify(await request.json() as any, pair.publicKey, { algorithms: ["ES256"] });
      assert.equal(verified.protectedHeader?.url, request.url);
      assert.equal(verified.protectedHeader?.nonce, nonce + nonces);
      const payload = new TextDecoder().decode(verified.payload);
      if (url.pathname === "/new-account") {
        assert.deepEqual(JSON.parse(payload), { onlyReturnExisting: true });
        assert.equal("d" in verified.protectedHeader!.jwk!, false);
        return Response.json({ status: "valid" }, { headers: { location: account } });
      }
      assert.equal(verified.protectedHeader?.kid, account);
      if (url.pathname === "/new-order") {
        assert.deepEqual(JSON.parse(payload), { identifiers: order.identifiers });
        return Response.json(order, { status: 201, headers: { location: origin + "/acme/order/1" } });
      }
      assert.equal(url.pathname, "/acme/order/1");
      assert.equal(payload, "");
      return Response.json(order);
    },
  });
  t.after(() => mf.dispose());
  const response = await mf.dispatchFetch("https://worker.invalid/");
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json() as any;
  assert.equal(result.account.account_url, account);
  assert.deepEqual(result.created.order, order);
  assert.deepEqual(result.observed, order);
  assert.deepEqual(signedURLs, [origin + "/new-account", origin + "/new-order", origin + "/acme/order/1"]);
});
