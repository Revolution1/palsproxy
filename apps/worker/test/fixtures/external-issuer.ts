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
import type { Bindings } from "../../src/types.ts";

import {
  CertificateIssuer as NativeCertificateIssuer,
  CertificateIssuerError,
  CertificateIssuerClaimMissing,
} from "../../src/adapters/certificate-issuer.ts";
export { CertificateIssuerError, CertificateIssuerClaimMissing };
export type TestIssuerBindings = Bindings & {
  CERTIFICATE_ISSUER_MODE?: string;
  CERTIFICATE_ISSUER_ORIGIN?: string;
  CERTIFICATE_ISSUER_TOKEN?: string;
};
// Test-only HTTP receipt transport for existing domain/recovery fixtures; never bundled in the product.
// Dedicated operator configuration, never a member-supplied endpoint. The caller
// must durably claim before create; this adapter never retries or polls for it.
export class CertificateIssuer extends NativeCertificateIssuer {
  constructor(env: TestIssuerBindings, fetcher: typeof fetch = fetch) {
    super(env, fetcher);
  }
  binding() {
    const mode =
      (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_MODE ?? "native";
    if (mode !== "native" && mode !== "external-test")
      throw new CertificateIssuerError();
    const parsed = certificateIssuerBindingSchema.safeParse({
      issuer_origin:
        mode === "native"
          ? this.env.APP_ORIGIN
          : (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_ORIGIN,
      issuer_id: this.env.CERTIFICATE_ISSUER_ID,
      account_url: this.env.CERTIFICATE_ISSUER_ACCOUNT_URL,
      account_key_sha256: this.env.CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256,
    });
    const token = (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_TOKEN;
    if (
      !parsed.success ||
      (mode === "external-test" &&
        (!token || token.length < 32 || token.length > 512))
    )
      throw new CertificateIssuerError();
    if (
      mode === "native" &&
      (!this.env.DB ||
        !this.env.CERTIFICATE_ISSUER_ACCOUNT_JWK ||
        this.env.CERTIFICATE_ISSUER_ACCOUNT_JWK.length > 4096)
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
  protected override async exchange(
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
    let endpoint: URL;
    const token = (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_TOKEN;
    try {
      const origin = new URL(
        (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_ORIGIN ?? "",
      );
      if (
        origin.protocol !== "https:" ||
        origin.username ||
        origin.password ||
        origin.pathname !== "/" ||
        origin.search ||
        origin.hash ||
        !token ||
        token.length < 32 ||
        token.length > 512 ||
        ![
          "create",
          "lookup",
          "dns",
          "dns-visibility",
          "challenge-accept",
          "challenge-lookup",
          "authorization",
          "issue",
          "issue-lookup",
          "issue-recover",
        ].includes(operation)
      )
        throw new Error();
      endpoint = new URL("/v1/orders/" + operation, origin);
    } catch {
      throw new CertificateIssuerError();
    }
    const body = JSON.stringify(input);
    if (new TextEncoder().encode(body).length > 32768)
      throw new CertificateIssuerError();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) controller.abort();
    const timer = setTimeout(abort, 35000);
    try {
      if (controller.signal.aborted) throw new Error();
      const response = await this.fetcher(endpoint, {
        method: "POST",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body,
      });
      const missingIssuance =
        operation === "issue-recover" && response.status === 404;
      if (!response.ok && !missingIssuance) {
        await response.body?.cancel().catch(() => {});
        throw new Error();
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (
            size >
            (missingIssuance
              ? 1024
              : issuanceOperation
                ? 2 * 1024 * 1024
                : 8192)
          )
            throw new Error();
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      const decoded = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
      if (missingIssuance) {
        if (decoded?.error === "claim_not_found")
          throw new CertificateIssuerClaimMissing();
        throw new Error();
      }
      const receipt = (
        issuanceOperation
          ? certificateIssuanceReceiptSchema
          : operation === "authorization"
            ? certificateAuthorizationReceiptSchema
            : challengeOperation
              ? certificateChallengeReceiptSchema
              : operation === "dns-visibility"
                ? certificateIssuerDNSVisibilitySchema
                : operation === "dns"
                  ? certificateIssuerDNSReceiptSchema
                  : certificateIssuerReceiptSchema
      ).parse(decoded);
      for (const key of [
        "issuer_origin",
        "issuer_id",
        "claim_id",
        "request_id",
        "csr_sha256",
        "account_url",
        "account_key_sha256",
      ] as const)
        if (receipt[key] !== input[key]) throw new Error();
      if (operation === "dns" || operation === "dns-visibility") {
        const { proof } =
          operation === "dns"
            ? certificateIssuerDNSReceiptSchema.parse(receipt)
            : certificateIssuerDNSVisibilitySchema.parse(receipt);
        for (const key of [
          "request_id",
          "machine_id",
          "node_id",
          "node_revision",
          "server_name",
        ] as const)
          if (proof[key] !== input[key]) throw new Error();
      }
      return receipt;
    } catch (error) {
      if (error instanceof CertificateIssuerClaimMissing) throw error;
      throw new CertificateIssuerError();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
}
