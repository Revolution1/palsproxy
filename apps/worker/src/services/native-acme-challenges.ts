import { certificateChallengeClaimSchema, certificateChallengeReceiptSchema } from "@palsproxy/contracts";
import { AcmeClientError } from "../adapters/acme-client.ts";
import { CertificateTXTResolver } from "../adapters/certificate-txt-resolver.ts";
import { NativeAcmeActionsRepository } from "../repositories/native-acme-actions.ts";
import { NativeAcmeOrders } from "./native-acme-orders.ts";
import { NativeAcmeObservations } from "./native-acme-observations.ts";

export class NativeAcmeChallenges extends NativeAcmeObservations {
  readonly actions: NativeAcmeActionsRepository;
  constructor(orders: NativeAcmeOrders, resolver?: CertificateTXTResolver) {
    super(orders, resolver);
    this.actions = new NativeAcmeActionsRepository(orders.repo.db, orders.env);
  }
  async challenge(operation: "accept" | "lookup", raw: unknown, signal?: AbortSignal) {
    const input = certificateChallengeClaimSchema.parse(raw);
    const { proof, ...claim } = input;
    const order = await this.orders.request("lookup", claim, signal);
    if (order.state !== "order_known" || order.order_url !== proof.order_url) throw new AcmeClientError();
    const existing = await this.actions.read("challenge", input);
    if (existing) return certificateChallengeReceiptSchema.parse(existing);
    if (operation === "lookup") throw new AcmeClientError();
    const fresh = await this.visibility(claim, order.order_url, signal);
    if (fresh.proof.authorization_url !== proof.authorization_url) throw new AcmeClientError();
    const alreadyValid = fresh.proof.authorization_state === "valid";
    if (!alreadyValid && (JSON.stringify(fresh.proof) !== JSON.stringify(proof) || fresh.visibility.state !== "visible")) throw new AcmeClientError();
    const initial = certificateChallengeReceiptSchema.parse({ ...order, proof, acceptance_state: "submitted" });
    const journal = await this.actions.claim("challenge", input, initial);
    if (!journal.owned) return certificateChallengeReceiptSchema.parse(journal.receipt);
    try {
      if (signal?.aborted || Math.floor(Date.now() / 1000) - fresh.visibility.observed_at > 60) throw new AcmeClientError();
      const state = alreadyValid ? "valid" : (await this.orders.client.acceptChallenge(input.account_url, proof.challenge_url!, signal)).status;
      if (state === "invalid") throw new AcmeClientError();
      return certificateChallengeReceiptSchema.parse(await this.actions.record("challenge", input, { ...initial, acceptance_state: state }));
    } catch {
      // An unknown acceptance must not be retried. Authorization observation is
      // the separate read path that can establish subsequent CA success/failure.
      return certificateChallengeReceiptSchema.parse(await this.actions.read("challenge", input));
    }
  }
}
