import {
  certificateOrderClaimSchema, certificateIssuerDNSReceiptSchema,
  certificateAuthorizationReceiptSchema, certificateIssuerDNSVisibilitySchema,
} from "@palsproxy/contracts";
import { AcmeClientError } from "../adapters/acme-client.ts";
import { CertificateTXTResolver } from "../adapters/certificate-txt-resolver.ts";
import { NativeAcmeOrders } from "./native-acme-orders.ts";

/** Reads original CA resources only; never accepts challenges or writes DNS. */
export class NativeAcmeObservations {
  readonly orders: NativeAcmeOrders;
  readonly resolver: CertificateTXTResolver;
  constructor(orders: NativeAcmeOrders, resolver = new CertificateTXTResolver()) {
    this.orders = orders;
    this.resolver = resolver;
  }
  binding() { return this.orders.binding(); }
  request(operation: "create" | "lookup", raw: unknown, signal?: AbortSignal) {
    return this.orders.request(operation, raw, signal);
  }

  private async observe(raw: unknown, expectedOrderURL: string, signal?: AbortSignal) {
    const input = certificateOrderClaimSchema.parse(raw);
    const receipt = await this.orders.request("lookup", input, signal);
    if (receipt.state !== "order_known" || receipt.order_url !== expectedOrderURL) throw new AcmeClientError();
    const order = await this.orders.client.readOrder(input.account_url, expectedOrderURL, input.server_name, signal);
    const authorizationURL = order.authorizations[0];
    const auth = await this.orders.client.authorization(input.account_url, authorizationURL, input.server_name, signal);
    const intent = { request_id: input.request_id, machine_id: input.machine_id, node_id: input.node_id, node_revision: input.node_revision, server_name: input.server_name };
    const observedAt = Math.floor(Date.now() / 1000);
    const orderExpires = order.expires ? Math.floor(Date.parse(order.expires) / 1000) : undefined;
    const authExpires = auth.expires ? Math.floor(Date.parse(auth.expires) / 1000) : undefined;
    const reason = order.status === "invalid" ? "order_invalid"
      : orderExpires !== undefined && orderExpires <= observedAt ? "order_expired"
      : auth.status === "invalid" ? "authorization_invalid"
      : auth.status === "revoked" ? "authorization_revoked"
      : auth.status === "deactivated" ? "authorization_deactivated"
      : auth.status === "expired" || (authExpires !== undefined && authExpires <= observedAt) ? "authorization_expired" : undefined;
    const authorization = certificateAuthorizationReceiptSchema.parse({
      ...receipt, authorization: {
        ...intent, order_url: expectedOrderURL, authorization_url: authorizationURL,
        order_state: order.status, authorization_state: auth.status,
        ...(orderExpires !== undefined ? { order_expires_at: orderExpires } : {}),
        ...(authExpires !== undefined ? { authorization_expires_at: authExpires } : {}),
        observed_at: observedAt, state: reason ? "failed" : auth.status === "valid" ? "valid" : "pending",
        ...(reason ? { reason } : {}),
      },
    });
    return { receipt, auth, intent, authorization, authorizationURL };
  }

  async authorization(raw: unknown, expectedOrderURL: string, signal?: AbortSignal) {
    return (await this.observe(raw, expectedOrderURL, signal)).authorization;
  }

  async dns(raw: unknown, expectedOrderURL: string, signal?: AbortSignal) {
    const { receipt, auth, intent, authorization, authorizationURL } = await this.observe(raw, expectedOrderURL, signal);
    if (authorization.authorization.state === "failed") throw new AcmeClientError();
    if (auth.status === "pending" && (!auth.dns || !auth.txtValue || auth.dns.status === "invalid")) throw new AcmeClientError();
    return certificateIssuerDNSReceiptSchema.parse({
      ...receipt, proof: {
        ...intent, order_url: expectedOrderURL, authorization_url: authorizationURL, authorization_state: auth.status,
        ...(auth.status === "pending" ? { challenge_url: auth.dns!.url, challenge_state: auth.dns!.status, name: "_acme-challenge." + intent.server_name, value: auth.txtValue } : {}),
      },
    });
  }

  async visibility(raw: unknown, expectedOrderURL: string, signal?: AbortSignal) {
    const receipt = await this.dns(raw, expectedOrderURL, signal);
    const visibility = receipt.proof.authorization_state === "valid"
      ? { state: "not_required", observed_at: Math.floor(Date.now() / 1000), ttl: 0, dnssec_verified: false }
      : await this.resolver.observe(receipt.proof.name!, receipt.proof.value!, signal);
    return certificateIssuerDNSVisibilitySchema.parse({ ...receipt, visibility });
  }
}
