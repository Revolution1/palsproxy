import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { certificateAuthority } from "./fixtures/native-certificate.ts";
import { verifyIssuedCertificate } from "../src/adapters/issued-certificate.ts";
import { AcmeClientError } from "../src/adapters/acme-client.ts";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { X509Certificate, createHash } from "node:crypto";
import { letsEncryptRoots, letsEncryptRootFingerprints } from "../src/trust/letsencrypt-roots.ts";
const csr = JSON.parse(await readFile(new URL("./fixtures/agent-certificate-request.json", import.meta.url), "utf8"));
const origin = "https://acme-staging-v02.api.letsencrypt.org";
const input = { ...csr, claim_id: crypto.randomUUID(), issuer_origin: "https://worker.example.test", issuer_id: crypto.randomUUID(), account_url: origin + "/acme/acct/1", account_key_sha256: "a".repeat(64) };

test("bundled official roots have pinned DER identities and isolated staging/production trust", () => {
  const seen = new Set<string>();
  for (const [environment, pem] of Object.entries(letsEncryptRoots)) {
    const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)!;
    assert.equal(blocks.length, environment === "staging" ? 4 : 2);
    for (const block of blocks) {
      const certificate = new X509Certificate(block), hash = createHash("sha256").update(certificate.raw).digest("hex");
      assert.equal(certificate.ca, true); assert.equal(certificate.verify(certificate.publicKey), true);
      assert.equal(certificate.subject.includes("(STAGING)"), environment === "staging");
      assert.ok(letsEncryptRootFingerprints.some(record => record.name.startsWith(environment) && record.der_sha256 === hash));
      assert.equal(seen.has(hash), false); seen.add(hash);
    }
  }
});

test("issued chain validates original Agent CSR, exact name, trust, usage and dates", async () => {
  const ca = await certificateAuthority();
  const chain = await ca.issue(csr.csr_pem, csr.server_name);
  const result = await verifyIssuedCertificate(input, origin + "/order/1", origin + "/cert/1", chain, ca.root);
  assert.equal(result.csr_sha256, csr.csr_sha256);
  assert.equal(result.server_name, csr.server_name);
  assert.match(result.fingerprint_sha256, /^[a-f0-9]{64}$/);
  for (const options of [{ name: "wrong.example.test" }, { expired: true }, { clientOnly: true }, { ca: true }, { wrongKey: true }]) {
    await assert.rejects(verifyIssuedCertificate(input, origin + "/order/1", origin + "/cert/1", await ca.issue(csr.csr_pem, csr.server_name, options), ca.root), AcmeClientError);
  }
  const other = await certificateAuthority();
  await assert.rejects(verifyIssuedCertificate(input, origin + "/order/1", origin + "/cert/1", chain, other.root), AcmeClientError);
  await assert.rejects(verifyIssuedCertificate(input, origin + "/order/1", origin + "/cert/1", chain + "PRIVATE-GARBAGE", ca.root), AcmeClientError);
});

test("PKIjs certificate validation executes in workerd without Node compatibility or network", async t => {
  const ca = await certificateAuthority(), chain = await ca.issue(csr.csr_pem, csr.server_name);
  const bundle = await build({ bundle: true, format: "esm", platform: "browser", conditions: ["workerd"], write: false,
    stdin: { resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)), contents: `import {verifyIssuedCertificate} from './issued-certificate.ts';export default {async fetch(request){const p=await request.json();try{return Response.json(await verifyIssuedCertificate(p.input,p.order,p.url,p.chain,p.root));}catch{return new Response(null,{status:400});}}};` } });
  const mf = createTestWorker({ modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-08-06", outboundService: () => { throw new Error("certificate admission cannot use external IO"); } });
  t.after(() => mf.dispose());
  const send = (root: string) => mf.dispatchFetch("https://local.invalid/", { method: "POST", body: JSON.stringify({ input, order: origin + "/order/1", url: origin + "/cert/1", chain, root }) });
  const accepted = await send(ca.root);
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json() as any).csr_sha256, csr.csr_sha256);
  assert.equal((await send((await certificateAuthority()).root)).status, 400);
});
