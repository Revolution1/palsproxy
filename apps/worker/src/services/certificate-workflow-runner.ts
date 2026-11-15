import { certificateWorkflowStore } from "../repositories/certificate-workflow-store.ts";
import { cancelCertificateWorkflow } from "./certificate-workflow-cancellation.ts";
import { CertificateDeploymentsService } from "./certificate-deployments.ts";
import type { Bindings } from "../types.ts";
import { CertificateIssuer } from "../adapters/certificate-issuer.ts";
import { CertificateOrderExecutionService } from "./certificate-order-execution.ts";
import { CertificateTXTOperationsService } from "./certificate-txt-operations.ts";
import { CertificateChallengeOperationsService } from "./certificate-challenge-operations.ts";
import { CertificateIssuanceOperationsService } from "./certificate-issuance-operations.ts";
import { AppError } from "./errors.ts";
/** One durable stage per claim. Existing services own all external idempotency and recovery. */
export class CertificateWorkflowRunner {
  readonly repo: ReturnType<typeof certificateWorkflowStore>;
  readonly issuer: CertificateIssuer;
  readonly order: CertificateOrderExecutionService;
  readonly txt: CertificateTXTOperationsService;
  readonly challenge: CertificateChallengeOperationsService;
  readonly deployments: CertificateDeploymentsService;
  readonly issuance: CertificateIssuanceOperationsService;
  constructor(
    env: Bindings,
    issuer = new CertificateIssuer(env),
    txt = new CertificateTXTOperationsService(env, issuer),
  ) {
    this.repo = certificateWorkflowStore(env);
    this.deployments = new CertificateDeploymentsService(env);
    this.issuer = issuer;
    this.order = new CertificateOrderExecutionService(env, issuer);
    this.txt = txt;
    this.challenge = new CertificateChallengeOperationsService(env, issuer);
    this.issuance = new CertificateIssuanceOperationsService(env, issuer);
  }
  async runOne(id: string) {
    const binding = this.issuer.binding();
    const a = await this.repo.claim(id, binding);
    if (!a) {
      await this.repo.blockUnclaimable(id, binding);
      return;
    }
    try {
      const c = await this.repo.inspect(a);
      const args = [a, c.machine_id, c.node_id, id] as const;
      let next: string | undefined;
      switch (a.stage) {
        case "preparing":
          if (c.task_state === "csr_ready") next = "order";
          break;
        case "order":
          if (
            (await this.order.execute(...args, "start")).state === "order_known"
          )
            next = "dns";
          break;
        case "dns": {
          const result = await this.txt.execute(...args);
          if (result.state === "present" || result.state === "not_required")
            next = "challenge";
          break;
        }
        case "challenge": {
          const result = await this.challenge.start(...args);
          if (
            result.state === "authorization_valid" ||
            result.state === "authorization_failed"
          )
            next = "cleanup";
          break;
        }
        case "cleanup": {
          let cleaned =
            c.txt_state === null ||
            c.txt_state === "not_required" ||
            c.txt_state === "cleaned";
          if (!cleaned)
            cleaned = (await this.txt.cleanup(...args)).state === "cleaned";
          if (cleaned) {
            if (c.challenge_state === "authorization_failed") {
              await this.repo.attention(a, "authorization_failed");
              return;
            }
            next = "issuance";
          }
          break;
        }
        case "issuance":
          if (
            (await this.issuance.execute(...args, "start")).state === "issued"
          )
            next = "delivery";
          break;
        case "delivery": {
          if (!c.deploy) {
            if (await this.repo.complete(a)) return;
            break;
          }
          const current = await this.deployments.repo.read(...args, true);
          if (current.received_at !== null) {
            await this.deployments.select(...args, c.machine_revision);
            next = "loading";
          }
          break;
        }
        case "loading":
          if (await this.repo.complete(a)) return;
          break;
        default:
          await this.repo.release(a, 300);
          return;
      }
      if (next) await this.repo.advance(a, next);
      else await this.repo.release(a, 30);
    } catch (error) {
      if (
        error instanceof AppError &&
        ["revision_conflict", "forbidden", "not_found"].includes(error.code)
      ) {
        await this.repo.attention(a, "authorization_changed");
        return;
      }
      // Preserve unresolved external claims; subsequent start calls recover, never blindly retry.
      try {
        await this.repo.release(a, 60);
      } catch {
        await this.repo.attention(a, "execution_unavailable");
      }
    }
  }
  async runPending(limit = 5) {
    let binding;
    try {
      binding = this.issuer.binding();
    } catch {
      return;
    }
    const began = Date.now();
    for (const id of await this.repo.dueCleanup(limit)) {
      if (Date.now() - began >= 20000) break;
      await cancelCertificateWorkflow(this, id);
    }
    for (const id of await this.repo.due(limit)) {
      if (Date.now() - began >= 20000) break;
      await this.runOne(id);
    }
  }
}
