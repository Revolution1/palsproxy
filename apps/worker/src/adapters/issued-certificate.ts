import "reflect-metadata";
import {
  X509Certificate,
  Pkcs10CertificateRequest,
  SubjectAlternativeNameExtension,
  ExtendedKeyUsageExtension,
  BasicConstraintsExtension,
} from "@peculiar/x509";
import {
  Certificate,
  CertificateChainValidationEngine,
  CryptoEngine,
} from "pkijs";
import {
  certificateOrderClaimSchema,
  certificateIssuedChainSchema,
} from "@palsproxy/contracts";
import { AcmeClientError } from "./acme-client.ts";
import { verifyCertificateRequest } from "./certificate-request.ts";

function certificateBlocks(pem: string, maxCount: number) {
  if (typeof pem !== "string" || pem.length > 1024 * 1024)
    throw new AcmeClientError();
  const blocks = pem.match(
    /-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----/g,
  );
  if (
    !blocks?.length ||
    blocks.length > maxCount ||
    pem
      .replace(
        /-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----/g,
        "",
      )
      .trim()
  )
    throw new AcmeClientError();
  for (const block of blocks)
    if (block.length > 65536) throw new AcmeClientError();
  return blocks;
}

/** Independent trust alternatives; each attempt must validate the FULL path. */
export function issuedCertificateTrustAnchors(pem: string) {
  try {
    return certificateBlocks(pem, 5);
  } catch {
    throw new AcmeClientError();
  }
}

function certificateBytes(pem: string, maxCount: number) {
  return certificateBlocks(pem, maxCount).map((block) => {
    if (block.length > 65536) throw new AcmeClientError();
    const body = block.replace(/-----[^-]+-----|\s/g, "");
    const binary = atob(body);
    if (btoa(binary) !== body) throw new AcmeClientError();
    return Uint8Array.from(binary, (character) => character.charCodeAt(0))
      .buffer;
  });
}
const equalBytes = (left: ArrayBuffer, right: ArrayBuffer) => {
  const a = new Uint8Array(left),
    b = new Uint8Array(right);
  return a.length === b.length && a.every((v, i) => v === b[i]);
};

/** Identity evidence only; MUST NOT be delivered before trust verification. */
export async function inspectIssuedCertificateIdentity(
  raw: unknown,
  orderURL: string,
  certificateURL: string,
  chainPEM: string,
) {
  try {
    const input = certificateOrderClaimSchema.parse(raw);
    if (
      new URL(input.account_url).origin !== new URL(orderURL).origin ||
      new URL(orderURL).origin !== new URL(certificateURL).origin
    )
      throw new AcmeClientError();
    const intent = {
      request_id: input.request_id,
      machine_id: input.machine_id,
      node_id: input.node_id,
      node_revision: input.node_revision,
      server_name: input.server_name,
    };
    await verifyCertificateRequest(
      { ...intent, csr_pem: input.csr_pem, csr_sha256: input.csr_sha256 },
      intent,
    );
    const chain = certificateBytes(chainPEM, 10).map(
        (bytes) => new X509Certificate(bytes),
      ),
      leaf = chain[0];
    const csr = new Pkcs10CertificateRequest(input.csr_pem);
    if (!equalBytes(leaf.publicKey.rawData, csr.publicKey.rawData))
      throw new AcmeClientError();
    const san = leaf.getExtension(SubjectAlternativeNameExtension);
    if (
      san?.names.items.length !== 1 ||
      san.names.items[0].type !== "dns" ||
      san.names.items[0].value !== input.server_name
    )
      throw new AcmeClientError();
    if (leaf.getExtension(BasicConstraintsExtension)?.ca)
      throw new AcmeClientError();
    if (
      !leaf
        .getExtension(ExtendedKeyUsageExtension)
        ?.usages.includes("1.3.6.1.5.5.7.3.1")
    )
      throw new AcmeClientError();
    const fingerprint = [
      ...new Uint8Array(await crypto.subtle.digest("SHA-256", leaf.rawData)),
    ]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    return certificateIssuedChainSchema.parse({
      ...intent,
      csr_sha256: input.csr_sha256,
      order_url: orderURL,
      certificate_url: certificateURL,
      chain_pem: chain
        .map(
          (cert) => cert.toString("pem").replaceAll("\r\n", "\n").trim() + "\n",
        )
        .join(""),
      fingerprint_sha256: fingerprint,
      not_before: leaf.notBefore.toISOString(),
      not_after: leaf.notAfter.toISOString(),
    });
  } catch {
    throw new AcmeClientError();
  }
}

/** PKIjs validates the complete path/constraints in one bounded unit, no IO.
 * Do not replace with independent pair checks: constraints span the full path.
 */
export async function verifyIssuedCertificateTrust(
  chainPEM: string,
  trustPEM: string,
) {
  try {
    const chain = certificateBytes(chainPEM, 10),
      roots = certificateBytes(trustPEM, 5);
    const now = new Date();
    const engine = new CertificateChainValidationEngine({
      // PKIjs starts from the final certificate in its unsorted input pool.
      certs: [...chain.slice(1), chain[0]].map((bytes) =>
        Certificate.fromBER(bytes),
      ),
      trustedCerts: roots.map((bytes) => Certificate.fromBER(bytes)),
      checkDate: now,
    });
    const result = await engine.verify(
      { passedWhenNotRevValues: true },
      new CryptoEngine({ name: "Workers", crypto }),
    );
    if (!result.result) throw new AcmeClientError();
    // Trust anchors are operator inputs, but their lifetime still matters.
    if (!result.certificatePath?.length) throw new AcmeClientError();
    for (const cert of result.certificatePath) {
      if (cert.notBefore.value > now || cert.notAfter.value <= now)
        throw new AcmeClientError();
    }
    return Math.min(
      ...result.certificatePath.map((cert) => cert.notAfter.value.getTime()),
    );
  } catch {
    throw new AcmeClientError();
  }
}

export async function verifyIssuedCertificate(
  raw: unknown,
  orderURL: string,
  certificateURL: string,
  chainPEM: string,
  trustPEM: string,
) {
  const identity = await inspectIssuedCertificateIdentity(
    raw,
    orderURL,
    certificateURL,
    chainPEM,
  );
  await verifyIssuedCertificateTrust(identity.chain_pem, trustPEM);
  return identity;
}
