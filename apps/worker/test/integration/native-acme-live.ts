import { createTestWorker } from "../fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Explicit read-only live check. Creates no CA account, order, DNS or cloud resource.
// With NODE_USE_ENV_PROXY=1, Node's outbound bridge honors HTTPS_PROXY; workerd
// still performs all key import, JWS signing and protocol handling itself.
test("workerd signed same-key lookup reaches real staging CA without registering an account", {
  skip: process.env.PALSPROXY_TEST_ACME_LIVE !== "1",
}, async t => {
  const origin = "https://acme-staging-v02.api.letsencrypt.org";
  const bundle = await build({
    bundle: true, format: "esm", platform: "browser", conditions: ["workerd"], write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../../src/adapters/", import.meta.url)),
      contents: `import {AcmeClient,AcmeClientError} from './acme-client.ts';
export default {async fetch() {
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const {kty,crv,x,y,d}=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const client=await AcmeClient.fromKey('staging',{kty,crv,x,y,d});
 try {await client.existingAccount();return Response.json({unexpected:'account_exists'},{status:500});}
 catch(e){if(!(e instanceof AcmeClientError))throw e;return Response.json({lookup:'rejected'});}
}};`,
    },
  });
  let posts = 0, confirmedMissing = false;
  const paths: string[] = [];
  const mf = createTestWorker({
    modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-08-06",
    outboundService: async (request: Request) => {
      const url = new URL(request.url);
      assert.equal(url.origin, origin);
      let body: string | undefined;
      if (request.method === "POST") {
        assert.equal(url.pathname, "/acme/new-acct");
        body = await request.text();
        const jws = JSON.parse(body);
        assert.deepEqual(JSON.parse(Buffer.from(jws.payload, "base64url").toString()), { onlyReturnExisting: true });
        posts++;
      } else {
        assert.ok((request.method === "GET" && url.pathname === "/directory") || (request.method === "HEAD" && url.pathname === "/acme/new-nonce"));
      }
      paths.push(url.pathname);
      const response = await fetch(url, { method: request.method, headers: Object.fromEntries(request.headers), body, redirect: "manual", signal: AbortSignal.timeout(12000) });
      const bytes = await response.arrayBuffer();
      assert.ok(bytes.byteLength < 32768);
      if (request.method === "POST") {
        assert.equal(response.status, 400);
        assert.equal(JSON.parse(new TextDecoder().decode(bytes)).type, "urn:ietf:params:acme:error:accountDoesNotExist");
        confirmedMissing = true;
      } else assert.ok(response.ok);
      return new Response(request.method === "HEAD" ? null : bytes, { status: response.status, headers: response.headers });
    },
  });
  t.after(() => mf.dispose());
  const response = await mf.dispatchFetch("https://native-acme-test.invalid/");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { lookup: "rejected" });
  assert.equal(posts, 1);
  assert.equal(confirmedMissing, true);
  assert.deepEqual(paths, ["/directory", "/acme/new-nonce", "/acme/new-acct"]);
});
