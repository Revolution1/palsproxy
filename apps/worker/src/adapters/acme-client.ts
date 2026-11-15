import {
  FlattenedSign, flattenedVerify, importJWK, exportSPKI,
  calculateJwkThumbprint, base64url, type JWK,
} from "jose";
import {
  z, certificateEnvironmentSchema, certificateOrderURLSchema,
  certificateAccountBindingSchema, certificateDNSNameSchema,
} from "@palsproxy/contracts";
import { CertificateIssuerError } from "./certificate-issuer.ts";

const origins = {
  staging: "https://acme-staging-v02.api.letsencrypt.org",
  production: "https://acme-v02.api.letsencrypt.org",
} as const;
type Environment = keyof typeof origins;
const encoder = new TextEncoder();
const coordinate = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const privateKeySchema = z.object({
  kty: z.literal("EC"), crv: z.literal("P-256"),
  x: coordinate, y: coordinate, d: coordinate,
}).strict();
const identifier = z.object({ type: z.literal("dns"), value: certificateDNSNameSchema });
const directorySchema = z.object({
  newNonce: z.string(), newAccount: z.string(), newOrder: z.string(),
  meta: z.object({ termsOfService: z.string().url().optional() }).optional(),
});
const orderSchema = z.object({
  status: z.enum(["pending", "ready", "processing", "valid", "invalid"]),
  identifiers: z.array(identifier).length(1),
  authorizations: z.array(certificateOrderURLSchema).length(1),
  finalize: certificateOrderURLSchema,
  certificate: certificateOrderURLSchema.optional(),
  expires: z.iso.datetime().optional(),
});
const authorizationSchema = z.object({
  status: z.enum(["pending", "valid", "invalid", "revoked", "deactivated", "expired"]),
  identifier,
  wildcard: z.boolean().optional(),
  expires: z.iso.datetime().optional(),
  challenges: z.array(z.object({
    type: z.string().max(64), url: certificateOrderURLSchema,
    status: z.enum(["pending", "processing", "valid", "invalid"]),
    // Other ACME challenge types need not use a token (e.g. dns-persist-01).
    // Validate the selected DNS-01 token below, not unrelated extensions.
    token: z.unknown().optional(),
  })).max(16),
});

/** Deliberately excludes remote error bodies, URLs and key material. */
export class AcmeClientError extends CertificateIssuerError {}

/** A single bounded CA exchange, not a workflow or retry engine.
 * Callers MUST persist mutation claims and authorize before invoking writes.
 * No account registration, key generation, polling or automatic retry occurs.
 */
export class AcmeClient {
  private readonly environment: Environment;
  private readonly privateKey: CryptoKey;
  private readonly publicJWK: JWK;
  readonly accountKeySHA256: string;
  readonly thumbprint: string;
  private readonly fetcher: typeof fetch;
  private cachedDirectory?: { value: z.infer<typeof directorySchema>; until: number };
  private constructor(
    environment: Environment, privateKey: CryptoKey, publicJWK: JWK,
    accountKeySHA256: string, thumbprint: string, fetcher: typeof fetch,
  ) {
    this.environment = environment;
    this.privateKey = privateKey;
    this.publicJWK = publicJWK;
    this.accountKeySHA256 = accountKeySHA256;
    this.thumbprint = thumbprint;
    this.fetcher = fetcher;
  }

  static async fromKey(environment: Environment, raw: unknown, fetcher: typeof fetch = fetch) {
    try {
      certificateEnvironmentSchema.parse(environment);
      const jwk = privateKeySchema.parse(raw);
      for (const value of [jwk.x, jwk.y, jwk.d])
        if (base64url.encode(base64url.decode(value)) !== value) throw new AcmeClientError();
      const publicJWK = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
      const privateKey = await importJWK(jwk, "ES256") as CryptoKey;
      const publicKey = await importJWK(publicJWK, "ES256") as CryptoKey;
      // Reject an inconsistent public/private JWK even on permissive runtimes.
      const proof = await new FlattenedSign(encoder.encode("palsproxy:acme-key-check"))
        .setProtectedHeader({ alg: "ES256" }).sign(privateKey);
      await flattenedVerify(proof, publicKey, { algorithms: ["ES256"] });
      const spki = await exportSPKI(publicKey);
      const der = Uint8Array.from(atob(spki.replace(/-----[^-]+-----|\s/g, "")), c => c.charCodeAt(0));
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", der));
      return new AcmeClient(environment, privateKey, publicJWK,
        [...digest].map(v => v.toString(16).padStart(2, "0")).join(""),
        await calculateJwkThumbprint(publicJWK), (...args) => fetcher(...args));
    } catch { throw new AcmeClientError(); }
  }

  private url(raw: string) {
    const url = certificateOrderURLSchema.safeParse(raw);
    if (!url.success || new URL(url.data).origin !== origins[this.environment]) throw new AcmeClientError();
    return url.data;
  }

  async directory(signal?: AbortSignal) {
    if (signal?.aborted) throw new AcmeClientError();
    // A workflow step makes several signed calls. Reuse only the validated
    // public endpoints; never cache nonces or authorization/order facts here.
    if (this.cachedDirectory && this.cachedDirectory.until > Date.now())
      return structuredClone(this.cachedDirectory.value);
    const response = await this.exchange(origins[this.environment] + "/directory", { method: "GET" }, 32768, signal);
    try {
      const data = directorySchema.parse(JSON.parse(response.body));
      const value = { ...data, newNonce: this.url(data.newNonce), newAccount: this.url(data.newAccount), newOrder: this.url(data.newOrder) };
      this.cachedDirectory = { value, until: Date.now() + 300_000 };
      return structuredClone(value);
    } catch { throw new AcmeClientError(); }
  }

  /** Same-key lookup only: cannot create an account or accept terms. */
  async existingAccount(signal?: AbortSignal) {
    const directory = await this.directory(signal);
    const result = await this.signed(directory.newAccount, { onlyReturnExisting: true }, undefined, directory.newNonce, signal);
    if (!result.location) throw new AcmeClientError();
    try {
      z.object({ status: z.literal("valid") }).parse(JSON.parse(result.body));
      return certificateAccountBindingSchema.parse({ account_url: this.url(result.location), account_key_sha256: this.accountKeySHA256 });
    } catch { throw new AcmeClientError(); }
  }

  /** Validates an independently pinned account before any order mutation. */
  async verifyAccount(raw: unknown, signal?: AbortSignal) {
    const pin = certificateAccountBindingSchema.safeParse(raw);
    if (!pin.success || pin.data.account_key_sha256 !== this.accountKeySHA256) throw new AcmeClientError();
    this.url(pin.data.account_url);
    const actual = await this.existingAccount(signal);
    if (actual.account_url !== pin.data.account_url) throw new AcmeClientError();
    return actual;
  }

  async createOrder(accountURL: string, serverName: string, signal?: AbortSignal) {
    this.url(accountURL);
    if (!certificateDNSNameSchema.safeParse(serverName).success) throw new AcmeClientError();
    const directory = await this.directory(signal);
    const response = await this.signed(directory.newOrder, { identifiers: [{ type: "dns", value: serverName }] }, accountURL, directory.newNonce, signal);
    if (response.status !== 201 || !response.location) throw new AcmeClientError();
    return { url: this.url(response.location), order: this.order(response.body, serverName) };
  }

  async readOrder(accountURL: string, orderURL: string, serverName: string, signal?: AbortSignal) {
    return this.order((await this.signed(orderURL, undefined, accountURL, undefined, signal)).body, serverName);
  }

  private order(body: string, serverName: string) {
    try {
      const order = orderSchema.parse(JSON.parse(body));
      if (order.identifiers[0].value !== serverName) throw new AcmeClientError();
      for (const url of [...order.authorizations, order.finalize, ...(order.certificate ? [order.certificate] : [])]) this.url(url);
      return order;
    } catch { throw new AcmeClientError(); }
  }

  async authorization(accountURL: string, authorizationURL: string, serverName: string, signal?: AbortSignal) {
    const response = await this.signed(authorizationURL, undefined, accountURL, undefined, signal);
    try {
      const auth = authorizationSchema.parse(JSON.parse(response.body));
      if (auth.wildcard || auth.identifier.value !== serverName) throw new AcmeClientError();
      for (const challenge of auth.challenges) this.url(challenge.url);
      const dns = auth.challenges.filter(c => c.type === "dns-01").map(c => ({
        ...c, token: z.string().regex(/^[A-Za-z0-9_-]{22,256}$/).parse(c.token),
      }));
      if (dns.length > 1 || (auth.status === "pending" && dns.length !== 1)) throw new AcmeClientError();
      if (!dns.length) return { ...auth, dns: undefined, txtValue: undefined };
      const digest = await crypto.subtle.digest("SHA-256", encoder.encode(dns[0].token + "." + this.thumbprint));
      return { ...auth, dns: dns[0], txtValue: base64url.encode(new Uint8Array(digest)) };
    } catch { throw new AcmeClientError(); }
  }

  async acceptChallenge(accountURL: string, challengeURL: string, signal?: AbortSignal) {
    // {} is challenge acceptance; an empty payload would only read its state.
    const result = await this.signed(challengeURL, {}, accountURL, undefined, signal);
    try {
      const challenge = z.object({ type: z.literal("dns-01"), url: z.literal(challengeURL), status: z.enum(["pending", "processing", "valid", "invalid"]) }).parse(JSON.parse(result.body));
      return challenge;
    } catch { throw new AcmeClientError(); }
  }

  /** Takes verified public CSR bytes; never generates or receives a node key. */
  async finalize(accountURL: string, finalizeURL: string, csr: Uint8Array, serverName: string, signal?: AbortSignal) {
    if (!csr.length || csr.length > 16384) throw new AcmeClientError();
    const result = await this.signed(finalizeURL, { csr: base64url.encode(csr) }, accountURL, undefined, signal);
    return this.order(result.body, serverName);
  }

  async certificate(accountURL: string, certificateURL: string, signal?: AbortSignal) {
    const result = await this.signed(certificateURL, undefined, accountURL, undefined, signal, 1024 * 1024);
    if (result.contentType?.split(";")[0].trim().toLowerCase() !== "application/pem-certificate-chain") throw new AcmeClientError();
    // Chain trust, CSR/name and validity verification belongs to admission/Agent.
    return result.body;
  }

  private async signed(url: string, payload: unknown, accountURL?: string, nonceURL?: string, signal?: AbortSignal, limit = 32768) {
    this.url(url);
    if (accountURL) this.url(accountURL);
    const directoryNonce = nonceURL ?? (await this.directory(signal)).newNonce;
    const nonce = (await this.exchange(directoryNonce, { method: "HEAD" }, 0, signal)).nonce;
    if (!nonce || !/^[A-Za-z0-9_-]{16,256}$/.test(nonce)) throw new AcmeClientError();
    try {
      const body = await new FlattenedSign(payload === undefined ? new Uint8Array() : encoder.encode(JSON.stringify(payload)))
        .setProtectedHeader({ alg: "ES256", nonce, url, ...(accountURL ? { kid: accountURL } : { jwk: this.publicJWK }) })
        .sign(this.privateKey);
      return await this.exchange(url, { method: "POST", headers: { "content-type": "application/jose+json", accept: "application/json, application/pem-certificate-chain" }, body: JSON.stringify(body) }, limit, signal);
    } catch { throw new AcmeClientError(); }
  }

  private async exchange(url: string, init: RequestInit, maxBytes: number, signal?: AbortSignal) {
    this.url(url);
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, 15000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      controller.signal.throwIfAborted();
      const response = await this.fetcher(url, { ...init, signal: controller.signal, redirect: "manual" });
      reader = response.body?.getReader();
      if (!response.ok || response.redirected || (response.url && response.url !== url)) throw new AcmeClientError();
      const declared = response.headers.get("content-length");
      if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) throw new AcmeClientError();
      let body = "", length = 0;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      if (reader) for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.byteLength;
        if (length > maxBytes) throw new AcmeClientError();
        body += decoder.decode(chunk.value, { stream: true });
      }
      body += decoder.decode();
      return { status: response.status, body, location: response.headers.get("location"), nonce: response.headers.get("replay-nonce"), contentType: response.headers.get("content-type") };
    } catch { throw new AcmeClientError(); }
    finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      await reader?.cancel().catch(() => {});
      reader?.releaseLock();
    }
  }
}
