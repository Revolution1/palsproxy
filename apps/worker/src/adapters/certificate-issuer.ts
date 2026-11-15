import {
  certificateEnvironmentSchema,
  certificateEnvironmentForURL,
  certificateOrderClaimSchema,
  certificateIssuanceReceiptSchema,
  certificateAuthorizationReceiptSchema,
  certificateChallengeClaimSchema,
  certificateChallengeReceiptSchema,
  certificateIssuerDNSReceiptSchema,
  certificateIssuerDNSVisibilitySchema,
  certificateIssuerBindingSchema,
  certificateIssuerReceiptSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";

export class CertificateIssuerError extends Error {
  constructor() {
    super(
      "Certificate issuer result is unconfirmed; reconcile the original claim.",
    );
  }
}
export class CertificateIssuerClaimMissing extends CertificateIssuerError {}
// Dedicated operator configuration, never a member-supplied endpoint. The caller
// must durably claim before create; this adapter never retries or polls for it.
export class CertificateIssuer {
  readonly env: Bindings;
  readonly fetcher: typeof fetch;
  private nativeInstance?: Promise<
    import("../services/native-acme-issuance.ts").NativeAcmeIssuance
  >;
  constructor(env: Bindings, fetcher: typeof fetch = fetch) {
    this.env = env;
    this.fetcher = (...args) => fetcher(...args);
  }
  binding() {
    const parsed = certificateIssuerBindingSchema.safeParse({
      issuer_origin: this.env.APP_ORIGIN,
      issuer_id: this.env.CERTIFICATE_ISSUER_ID,
      account_url: this.env.CERTIFICATE_ISSUER_ACCOUNT_URL,
      account_key_sha256: this.env.CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256,
    });
    if (
      !parsed.success ||
      (this.env.DATABASE_PROVIDER === "postgres" ? !this.env.PG_IDENTITY_RPC && !this.env.PG : !this.env.DB) ||
      !this.env.CERTIFICATE_ISSUER_ACCOUNT_JWK ||
      this.env.CERTIFICATE_ISSUER_ACCOUNT_JWK.length > 4096
    )
      throw new CertificateIssuerError();
    const environment = certificateEnvironmentSchema.safeParse(
      this.env.CERTIFICATE_ISSUER_ENVIRONMENT ?? "staging",
    );
    if (
      !environment.success ||
      certificateEnvironmentForURL(parsed.data.account_url) !== environment.data
    )
      throw new CertificateIssuerError();
    return parsed.data;
  }
  async request(
    operation: "create" | "lookup",
    raw: unknown,
    signal?: AbortSignal,
  ) {
    return certificateIssuerReceiptSchema.parse(
      await this.exchange(operation, raw, signal),
    );
  }
  async dns(raw: unknown, expectedOrderURL: string, signal?: AbortSignal) {
    const result = certificateIssuerDNSReceiptSchema.parse(
      await this.exchange("dns", raw, signal),
    );
    if (result.order_url !== expectedOrderURL)
      throw new CertificateIssuerError();
    return result;
  }
  async visibility(
    raw: unknown,
    expectedOrderURL: string,
    signal?: AbortSignal,
  ) {
    const result = certificateIssuerDNSVisibilitySchema.parse(
      await this.exchange("dns-visibility", raw, signal),
    );
    const now = Math.floor(Date.now() / 1000);
    if (
      result.order_url !== expectedOrderURL ||
      result.visibility.observed_at > now + 5 ||
      result.visibility.observed_at < now - 60
    )
      throw new CertificateIssuerError();
    return result;
  }
  async challenge(
    operation: "accept" | "lookup",
    raw: unknown,
    signal?: AbortSignal,
  ) {
    const input = certificateChallengeClaimSchema.safeParse(raw);
    if (!input.success) throw new CertificateIssuerError();
    const result = certificateChallengeReceiptSchema.parse(
      await this.exchange(
        operation === "accept" ? "challenge-accept" : "challenge-lookup",
        input.data,
        signal,
      ),
    );
    if (JSON.stringify(result.proof) !== JSON.stringify(input.data.proof))
      throw new CertificateIssuerError();
    return result;
  }
  async authorization(
    raw: unknown,
    expectedOrderURL: string,
    signal?: AbortSignal,
  ) {
    const input = certificateOrderClaimSchema.safeParse(raw);
    if (!input.success) throw new CertificateIssuerError();
    const result = certificateAuthorizationReceiptSchema.parse(
      await this.exchange("authorization", input.data, signal),
    );
    const now = Math.floor(Date.now() / 1000),
      observed = result.authorization;
    if (
      result.order_url !== expectedOrderURL ||
      observed.observed_at > now + 5 ||
      observed.observed_at < now - 60
    )
      throw new CertificateIssuerError();
    for (const key of [
      "request_id",
      "machine_id",
      "node_id",
      "node_revision",
      "server_name",
    ] as const)
      if (observed[key] !== input.data[key]) throw new CertificateIssuerError();
    return result;
  }
  async issuance(
    operation: "issue" | "issue-lookup" | "issue-recover",
    raw: unknown,
    expectedOrderURL: string,
    signal?: AbortSignal,
  ) {
    const input = certificateOrderClaimSchema.parse(raw);
    const result = certificateIssuanceReceiptSchema.parse(
      await this.exchange(operation, input, signal),
    );
    if (result.order_url !== expectedOrderURL)
      throw new CertificateIssuerError();
    if (result.certificate) {
      for (const key of [
        "request_id",
        "machine_id",
        "node_id",
        "node_revision",
        "server_name",
        "csr_sha256",
      ] as const)
        if (result.certificate[key] !== input[key])
          throw new CertificateIssuerError();
    }
    return result;
  }
  protected async exchange(
    operation:
      | "create"
      | "lookup"
      | "dns"
      | "dns-visibility"
      | "challenge-accept"
      | "challenge-lookup"
      | "authorization"
      | "issue"
      | "issue-lookup"
      | "issue-recover",
    raw: unknown,
    signal?: AbortSignal,
  ) {
    const issuanceOperation =
      operation === "issue" ||
      operation === "issue-lookup" ||
      operation === "issue-recover";
    const challengeOperation =
      operation === "challenge-accept" || operation === "challenge-lookup";
    const parsed = (
      challengeOperation
        ? certificateChallengeClaimSchema
        : certificateOrderClaimSchema
    ).safeParse(raw);
    if (!parsed.success) throw new CertificateIssuerError();
    const input = parsed.data;
    const binding = this.binding();
    for (const key of [
      "issuer_origin",
      "issuer_id",
      "account_url",
      "account_key_sha256",
    ] as const)
      if (input[key] !== binding[key]) throw new CertificateIssuerError();
    {
      try {
        this.nativeInstance ??=
          import("../services/native-certificate-issuer.ts").then((module) =>
            module.nativeCertificateIssuer(this.env, binding, this.fetcher),
          );
        const native = await this.nativeInstance;
        if (operation === "create" || operation === "lookup")
          return await native.request(operation, input, signal);
        if (
          operation === "challenge-accept" ||
          operation === "challenge-lookup"
        )
          return await native.challenge(
            operation === "challenge-accept" ? "accept" : "lookup",
            input,
            signal,
          );
        const original = await native.orders.request(
          "lookup",
          certificateOrderClaimSchema.parse(input),
          signal,
        );
        if (original.state !== "order_known" || !original.order_url)
          throw new CertificateIssuerError();
        if (operation === "dns")
          return await native.dns(input, original.order_url, signal);
        if (operation === "dns-visibility")
          return await native.visibility(input, original.order_url, signal);
        if (operation === "authorization")
          return await native.authorization(input, original.order_url, signal);
        return await native.issuance(
          operation,
          input,
          original.order_url,
          signal,
        );
      } catch (error) {
        if (error instanceof CertificateIssuerClaimMissing) throw error;
        throw new CertificateIssuerError();
      }
    }
  }
}
