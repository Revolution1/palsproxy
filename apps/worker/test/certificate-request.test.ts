import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  verifyCertificateRequest,
  CertificateRequestError,
} from "../src/adapters/certificate-request.ts";
import {
  Pkcs10CertificateRequestGenerator,
  SubjectAlternativeNameExtension,
  BasicConstraintsExtension,
  ChallengePasswordAttribute,
  type Extension,
} from "@peculiar/x509";
import { certificateRequestIntentSchema } from "@palsproxy/contracts";
const fixture = JSON.parse(
  await readFile(
    new URL("./fixtures/agent-certificate-request.json", import.meta.url),
    "utf8",
  ),
);
const { csr_pem: _pem, csr_sha256: _hash, ...intent } = fixture;
async function generated(
  options: {
    names?: { type: "dns" | "ip" | "email" | "url"; value: string }[];
    curve?: string;
    name?: string;
    extra?: Extension[];
    password?: boolean;
  } = {},
) {
  const curve = options.curve ?? "P-256";
  const keys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: curve },
    false,
    ["sign", "verify"],
  );
  const csr = await Pkcs10CertificateRequestGenerator.create(
    {
      keys,
      signingAlgorithm: { name: "ECDSA", hash: "SHA-256" },
      name: options.name,
      extensions: [
        new SubjectAlternativeNameExtension(
          options.names ?? [{ type: "dns", value: intent.server_name }],
        ),
        ...(options.extra ?? []),
      ],
      attributes: options.password
        ? [new ChallengePasswordAttribute("private-fixture-value")]
        : [],
    },
    crypto,
  );
  return {
    ...intent,
    csr_pem: csr.toString("pem"),
    csr_sha256: Buffer.from(
      await crypto.subtle.digest("SHA-256", csr.rawData),
    ).toString("hex"),
  };
}
test("CSR admission accepts real Go Agent bytes and preserves DER identity across PEM formatting", async () => {
  const result = await verifyCertificateRequest(fixture, intent);
  assert.equal(result.csr_sha256, fixture.csr_sha256);
  assert.deepEqual(Object.keys(result).sort(), Object.keys(fixture).sort());
  assert.deepEqual(
    await verifyCertificateRequest(
      {
        ...fixture,
        csr_pem: "\n" + fixture.csr_pem.replaceAll("\n", "\r\n") + "\n",
      },
      intent,
    ),
    result,
  );
});
test("CSR admission binds every field to independently supplied intent and rejects invalid names", async () => {
  for (const field of ["request_id", "machine_id", "node_id"]) {
    await assert.rejects(
      verifyCertificateRequest(
        { ...fixture, [field]: crypto.randomUUID() },
        intent,
      ),
      CertificateRequestError,
    );
  }
  await assert.rejects(
    verifyCertificateRequest({ ...fixture, node_revision: 2 }, intent),
    CertificateRequestError,
  );
  await assert.rejects(
    verifyCertificateRequest(
      { ...fixture, server_name: "other.example.invalid" },
      intent,
    ),
    CertificateRequestError,
  );
  await assert.rejects(
    verifyCertificateRequest({ ...fixture, private_key: "nope" }, intent),
    CertificateRequestError,
  );
  for (const server_name of [
    "*.example.invalid",
    "192.0.2.1",
    "::1",
    "node.example.invalid.",
    "Node.example.invalid",
    "localhost",
    "a..invalid",
    "-bad.example.invalid",
  ]) {
    assert.equal(
      certificateRequestIntentSchema.safeParse({ ...intent, server_name })
        .success,
      false,
      server_name,
    );
  }
});
test("CSR admission verifies signatures and rejects malformed envelopes without echoing input", async () => {
  const der = Buffer.from(
    fixture.csr_pem.replace(/-----[^\n]+-----/g, "").replaceAll("\n", ""),
    "base64",
  );
  der[der.length - 1] ^= 1;
  const tampered =
    "-----BEGIN CERTIFICATE REQUEST-----\n" +
    der.toString("base64") +
    "\n-----END CERTIFICATE REQUEST-----\n";
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", der)).toString(
    "hex",
  );
  const attempts = [
    { ...fixture, csr_pem: tampered, csr_sha256: hash },
    { ...fixture, csr_sha256: "0".repeat(64) },
    ...[
      fixture.csr_pem + fixture.csr_pem,
      "garbage\n" + fixture.csr_pem,
      fixture.csr_pem + "\ngarbage",
      fixture.csr_pem.replace("CERTIFICATE REQUEST", "PRIVATE KEY"),
      "x".repeat(24577),
    ].map((csr_pem) => ({ ...fixture, csr_pem })),
  ];
  for (const raw of attempts) {
    await assert.rejects(
      verifyCertificateRequest(raw, intent),
      (e: unknown) =>
        e instanceof CertificateRequestError &&
        e.message ===
          "Certificate request does not match the authorized intent.",
    );
  }
});
test("CSR admission rejects signed extra identities, attributes, extensions and unsupported curves", async () => {
  await verifyCertificateRequest(await generated(), intent);
  for (const options of [
    { names: [{ type: "dns" as const, value: "other.example.invalid" }] },
    {
      names: [
        { type: "dns" as const, value: intent.server_name },
        { type: "dns" as const, value: "extra.example.invalid" },
      ],
    },
    {
      names: [
        { type: "dns" as const, value: intent.server_name },
        { type: "ip" as const, value: "192.0.2.1" },
      ],
    },
    { names: [{ type: "dns" as const, value: "*.example.invalid" }] },
    { name: "CN=" + intent.server_name },
    { password: true },
    { curve: "P-384" },
    { extra: [new BasicConstraintsExtension(true, undefined, true)] },
    {
      extra: [
        new SubjectAlternativeNameExtension([
          { type: "dns", value: intent.server_name },
        ]),
      ],
    },
  ]) {
    await assert.rejects(
      verifyCertificateRequest(await generated(options), intent),
      CertificateRequestError,
    );
  }
});
