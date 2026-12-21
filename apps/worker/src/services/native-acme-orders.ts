import type { Bindings } from "../types.ts";
import type { Database } from "../database/port.ts";

import { certificateIssuerBindingSchema, certificateOrderClaimSchema, certificateIssuerReceiptSchema } from "@palsproxy/contracts";
import { AcmeClient, AcmeClientError } from "../adapters/acme-client.ts";
import { NativeAcmeOrdersRepository } from "../repositories/native-acme-orders.ts";

/** Internal native executor; not a public API and not yet the complete issuer.
 * Existing application services must authorize and claim before invoking it.
 */
export class NativeAcmeOrders {
  readonly env?: Bindings;
  readonly repo: NativeAcmeOrdersRepository;
  readonly client: AcmeClient;
  readonly pins: ReturnType<typeof certificateIssuerBindingSchema.parse>;
  constructor(db: Database, client: AcmeClient, pins: unknown, env?: Bindings) {
    this.env = env;
    this.repo = new NativeAcmeOrdersRepository(db, env);
    this.client = client;
    this.pins = certificateIssuerBindingSchema.parse(pins);
    if (this.pins.account_key_sha256 !== client.accountKeySHA256) throw new AcmeClientError();
  }

  binding() { return { ...this.pins }; }

  async request(operation: "create" | "lookup", raw: unknown, signal?: AbortSignal) {
    const input = certificateOrderClaimSchema.parse(raw);
    for (const key of ["issuer_origin", "issuer_id", "account_url", "account_key_sha256"] as const)
      if (input[key] !== this.pins[key]) throw new AcmeClientError();
    let row = await this.repo.read(input);
    if (!row && operation === "create") {
      const intent = { request_id: input.request_id, machine_id: input.machine_id, node_id: input.node_id, node_revision: input.node_revision, server_name: input.server_name };
      const { verifyCertificateRequest } = await import("../adapters/certificate-request.ts");
      await verifyCertificateRequest({ ...intent, csr_pem: input.csr_pem, csr_sha256: input.csr_sha256 }, intent);
      await this.client.verifyAccount({ account_url: this.pins.account_url, account_key_sha256: this.pins.account_key_sha256 }, signal);
      const claimed = await this.repo.claim(input);
      row = claimed.row;
      if (claimed.owned) {
        try {
          const order = await this.client.createOrder(input.account_url, input.server_name, signal);
          row = await this.repo.record(input, order.url);
        } catch {
          // May have reached CA. Never clear the journal or submit a new order.
          // If recording committed but its response was lost, recover that row.
          row = await this.repo.read(input);
        }
      }
    }
    // Read-only recovery of a missing dispatch cannot become a write.
    return certificateIssuerReceiptSchema.parse({
      ...this.pins, claim_id: input.claim_id, request_id: input.request_id, csr_sha256: input.csr_sha256,
      state: row?.state ?? "submitted", ...(row?.order_url ? { order_url: row.order_url } : {}),
    });
  }
}
