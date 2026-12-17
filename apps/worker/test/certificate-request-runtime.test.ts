import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
test("real Agent CSR signature is verified in Workers without Node compatibility or external IO", async (t) => {
  const fixture = JSON.parse(
    await readFile(
      new URL("./fixtures/agent-certificate-request.json", import.meta.url),
      "utf8",
    ),
  );
  const { csr_pem, csr_sha256, ...intent } = fixture;
  const bundle = await build({
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd"],
    write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)),
      contents: `import {verifyCertificateRequest} from './certificate-request.ts'; export default {async fetch(request){try{return Response.json(await verifyCertificateRequest(await request.json(),${JSON.stringify(intent)}));}catch(e){return Response.json({code:e.code},{status:400});}}};`,
    },
  });
  const mf = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    outboundService: () => {
      throw new Error("CSR verification must be local");
    },
  });
  t.after(() => mf.dispose());
  const send = (body: unknown) =>
    mf.dispatchFetch("https://local.invalid/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  const accepted = await send(fixture);
  assert.equal(accepted.status, 200, await accepted.clone().text());
  assert.equal(((await accepted.json()) as any).csr_sha256, csr_sha256);
  const der = Buffer.from(
    csr_pem.replace(/-----[^\n]+-----/g, "").replaceAll("\n", ""),
    "base64",
  );
  der[der.length - 1] ^= 1;
  const tampered = {
    ...fixture,
    csr_pem:
      "-----BEGIN CERTIFICATE REQUEST-----\n" +
      der.toString("base64") +
      "\n-----END CERTIFICATE REQUEST-----\n",
    csr_sha256: Buffer.from(
      await crypto.subtle.digest("SHA-256", der),
    ).toString("hex"),
  };
  assert.equal((await send(tampered)).status, 400);
  const rejected = await send({ ...fixture, csr_sha256: "0".repeat(64) });
  assert.equal(rejected.status, 400);
  assert.deepEqual(await rejected.json(), {
    code: "invalid_certificate_request",
  });
});
