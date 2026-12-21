import {
  certificateOrderClaimSchema,
  certificateIssuanceReceiptSchema,
} from "@palsproxy/contracts";
import { AcmeClientError } from "../adapters/acme-client.ts";
import { CertificateIssuerClaimMissing } from "../adapters/certificate-issuer.ts";
import { CertificateTXTResolver } from "../adapters/certificate-txt-resolver.ts";
import { NativeAcmeOrders } from "./native-acme-orders.ts";
import { NativeAcmeChallenges } from "./native-acme-challenges.ts";

import { NativeCertificateAdmissionsRepository } from "../repositories/native-certificate-admissions.ts";

export class NativeAcmeIssuance extends NativeAcmeChallenges {
  readonly trustPEM: string;
  readonly admissions: NativeCertificateAdmissionsRepository;
  constructor(
    orders: NativeAcmeOrders,
    trustPEM: string,
    resolver?: CertificateTXTResolver,
  ) {
    super(orders, resolver);
    if (!trustPEM || trustPEM.length > 1024 * 1024) throw new AcmeClientError();
    this.trustPEM = trustPEM;
    this.admissions = new NativeCertificateAdmissionsRepository(
      orders.repo.db,
      trustPEM,
      orders.env,
    );
  }
  async issuance(
    operation: "issue" | "issue-lookup" | "issue-recover",
    raw: unknown,
    expectedOrderURL: string,
    signal?: AbortSignal,
  ) {
    const input = certificateOrderClaimSchema.parse(raw);
    const receipt = await this.orders.request("lookup", input, signal);
    if (
      receipt.state !== "order_known" ||
      receipt.order_url !== expectedOrderURL
    )
      throw new AcmeClientError();
    let saved = await this.actions.read("issuance", input);
    if (
      saved &&
      certificateIssuanceReceiptSchema.parse(saved).issuance_state === "issued"
    )
      return certificateIssuanceReceiptSchema.parse(saved);
    if (!saved) {
      if (operation !== "issue") {
        if (operation === "issue-recover")
          throw new CertificateIssuerClaimMissing();
        throw new AcmeClientError();
      }
      const auth = await this.authorization(input, expectedOrderURL, signal);
      if (
        auth.authorization.state !== "valid" ||
        !["ready", "valid"].includes(auth.authorization.order_state)
      )
        throw new AcmeClientError();
      const initial = certificateIssuanceReceiptSchema.parse({
        ...receipt,
        issuance_state: "submitted",
      });
      const claimed = await this.actions.claim("issuance", input, initial);
      saved = claimed.receipt;
      if (claimed.owned && auth.authorization.order_state === "ready") {
        try {
          const order = await this.orders.client.readOrder(
            input.account_url,
            expectedOrderURL,
            input.server_name,
            signal,
          );
          if (order.status !== "ready") throw new AcmeClientError();
          const body = input.csr_pem.replace(/-----[^-]+-----|\s/g, "");
          const csr = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
          await this.orders.client.finalize(
            input.account_url,
            order.finalize,
            csr,
            input.server_name,
            signal,
          );
        } catch {
          // A lost finalize response only permits polling the original order.
          return certificateIssuanceReceiptSchema.parse(
            await this.actions.read("issuance", input),
          );
        }
      }
      // Never combine finalize with admission work in the same invocation.
      return certificateIssuanceReceiptSchema.parse(saved);
    }
    const admission = await this.admissions.read(input);
    if (admission) {
      if (admission.candidate.order_url !== expectedOrderURL)
        throw new AcmeClientError();
      if (admission.state === "identity_checked") {
        const { issuedCertificateTrustAnchors, verifyIssuedCertificateTrust } =
          await import("../adapters/issued-certificate.ts");
        const anchors = issuedCertificateTrustAnchors(this.trustPEM);
        if (admission.anchorIndex >= anchors.length)
          throw new AcmeClientError();
        let until: number;
        try {
          until = await verifyIssuedCertificateTrust(
            admission.candidate.chain_pem,
            anchors[admission.anchorIndex],
          );
        } catch (error) {
          if (!(error instanceof AcmeClientError)) throw error;
          await this.admissions.nextAnchor(input, admission.anchorIndex);
          return certificateIssuanceReceiptSchema.parse(saved);
        }
        await this.admissions.verify(input, until, admission.anchorIndex);
        return certificateIssuanceReceiptSchema.parse(saved);
      }
      if (
        !admission.validUntil ||
        admission.validUntil <= Date.now() ||
        Date.parse(admission.candidate.not_before) > Date.now()
      )
        throw new AcmeClientError();
      return certificateIssuanceReceiptSchema.parse(
        await this.actions.record("issuance", input, {
          ...receipt,
          issuance_state: "issued",
          certificate: admission.candidate,
        }),
      );
    }
    const order = await this.orders.client.readOrder(
      input.account_url,
      expectedOrderURL,
      input.server_name,
      signal,
    );
    if (order.status !== "valid" || !order.certificate)
      return certificateIssuanceReceiptSchema.parse(saved);
    const chain = await this.orders.client.certificate(
      input.account_url,
      order.certificate,
      signal,
    );
    const { inspectIssuedCertificateIdentity } =
      await import("../adapters/issued-certificate.ts");
    const identity = await inspectIssuedCertificateIdentity(
      input,
      expectedOrderURL,
      order.certificate,
      chain,
    );
    await this.admissions.retain(input, identity);
    return certificateIssuanceReceiptSchema.parse(saved);
  }
}
