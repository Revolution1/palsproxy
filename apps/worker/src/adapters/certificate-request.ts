import "reflect-metadata";
import {
  Pkcs10CertificateRequest,
  SubjectAlternativeNameExtension,
} from "@peculiar/x509";
import {
  certificateRequestIntentSchema,
  certificateSigningRequestSchema,
  type CertificateRequestIntent,
} from "@palsproxy/contracts";

export class CertificateRequestError extends Error {
  readonly code = "invalid_certificate_request";
  constructor() {
    super("Certificate request does not match the authorized intent.");
  }
}

/** Verifies possession and exact intent, NOT member or domain authorization.
 * The caller must load current authorized intent independently of the submitted
 * body, then recheck it before persisting/advancing the issuance operation.
 */
export async function verifyCertificateRequest(
  raw: unknown,
  expected: CertificateRequestIntent,
) {
  try {
    const intent = certificateRequestIntentSchema.parse(expected);
    const request = certificateSigningRequestSchema.parse(raw);
    for (const key of Object.keys(
      intent,
    ) as (keyof CertificateRequestIntent)[]) {
      if (request[key] !== intent[key]) throw new CertificateRequestError();
    }
    // Exactly one PEM block. The library also supports raw/base64 input, but
    // accepting those here would widen the agent wire contract unnecessarily.
    const match =
      /^\s*-----BEGIN CERTIFICATE REQUEST-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END CERTIFICATE REQUEST-----\s*$/.exec(
        request.csr_pem,
      );
    if (!match) throw new CertificateRequestError();
    const body = match[1].replace(/[\r\n]/g, "");
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    if (
      bytes.length === 0 ||
      bytes.length > 16384 ||
      btoa(String.fromCharCode(...bytes)) !== body
    )
      throw new CertificateRequestError();
    const csr = new Pkcs10CertificateRequest(bytes);
    const algorithm = csr.publicKey.algorithm as EcKeyAlgorithm;
    if (
      algorithm.name !== "ECDSA" ||
      algorithm.namedCurve !== "P-256" ||
      csr.signatureAlgorithm.name !== "ECDSA" ||
      csr.signatureAlgorithm.hash.name !== "SHA-256"
    )
      throw new CertificateRequestError();
    // The agent requests only SAN: reject attributes/extensions a CA could
    // otherwise interpret as additional identity or issuance capabilities.
    if (
      csr.subject !== "" ||
      csr.attributes.length !== 1 ||
      csr.attributes[0].type !== "1.2.840.113549.1.9.14" ||
      csr.attributes[0].values.length !== 1 ||
      csr.extensions.length !== 1
    )
      throw new CertificateRequestError();
    const san = csr.extensions[0];
    if (
      !(san instanceof SubjectAlternativeNameExtension) ||
      san.names.items.length !== 1 ||
      san.names.items[0].type !== "dns" ||
      san.names.items[0].value !== intent.server_name
    )
      throw new CertificateRequestError();
    if (!(await csr.verify(crypto))) throw new CertificateRequestError();
    const hash = [
      ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    ]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    if (hash !== request.csr_sha256) throw new CertificateRequestError();
    // Return only public canonical material. No library objects cross boundaries.
    return { ...intent, csr_pem: csr.toString("pem"), csr_sha256: hash };
  } catch {
    // Do not expose parser errors, subject names, attributes, or body content.
    throw new CertificateRequestError();
  }
}
