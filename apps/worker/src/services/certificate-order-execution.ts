import { PgCertificateOrders } from "../repositories/postgres/certificate-orders.ts";
import { PgCertificateTasks } from "../repositories/postgres/certificate-tasks.ts";
import { CertificateTasksRepository } from "../repositories/certificate-tasks.ts";
import { CertificateOrdersRepository } from "../repositories/certificate-orders.ts";
import {
  CertificateIssuer,
  CertificateIssuerError,
} from "../adapters/certificate-issuer.ts";
import type { Bindings } from "../types.ts";
import type { CertificateActor } from "../domain/certificate-workflow.ts";
import { AppError } from "./errors.ts";

// Shared business orchestration for member and automation entry points.
// Member and future API entry points must use the same repository checks.
export class CertificateOrderExecutionService {
  readonly repo: Pick<
    CertificateOrdersRepository,
    "read" | "prepare" | "claim" | "originalClaim" | "recordCreated"
  >;
  readonly tasks: Pick<CertificateTasksRepository, "read">;
  readonly issuer: Pick<CertificateIssuer, "binding" | "request">;
  constructor(
    env: Bindings,
    issuer: Pick<
      CertificateIssuer,
      "binding" | "request"
    > = new CertificateIssuer(env),
  ) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgCertificateOrders(env)
        : new CertificateOrdersRepository(env.DB);
    this.tasks =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgCertificateTasks(env)
        : new CertificateTasksRepository(env.DB);
    this.issuer = issuer;
  }
  async execute(
    p: CertificateActor,
    machine: string,
    node: string,
    id: string,
    action: "read" | "start" | "recover" | "retry",
  ) {
    // Verify every URL resource before configuration lookup or issuer contact.
    await this.tasks.read(
      p,
      machine,
      node,
      id,
      action === "start" || action === "retry",
    );
    return action === "read" ? this.repo.read(p, id) : this[action](p, id);
  }
  async start(p: CertificateActor, id: string) {
    let binding;
    try {
      binding = this.issuer.binding();
    } catch {
      throw new AppError(
        "service_unavailable",
        503,
        "签发执行器尚未正确配置。",
      );
    }
    const state = await this.repo.prepare(p, id, binding);
    if (state.state === "order_known") return state;
    if (state.state === "submitted")
      return this.send(
        p,
        id,
        "lookup",
        await this.repo.originalClaim(p, id, true),
        true,
      );
    const input = await this.repo.claim(p, id);
    return this.send(p, id, "create", input);
  }
  async recover(p: CertificateActor, id: string) {
    const state = await this.repo.read(p, id);
    if (state.state === "prepared" || state.state === "order_known")
      return state;
    const input = await this.repo.originalClaim(p, id);
    return this.send(p, id, "lookup", input);
  }
  // Reuse the original issuer claim under freshly checked write authority. The
  // executor, not an HTTP retry loop, decides whether any newOrder is still safe.
  async retry(p: CertificateActor, id: string) {
    const state = await this.repo.read(p, id, true);
    if (!state.authorization_current)
      throw new AppError("revision_conflict", 409, "证书任务或授权已变化。");
    if (state.state === "order_known") return state;
    if (state.state === "prepared") return this.start(p, id);
    const input = await this.repo.originalClaim(p, id, true);
    return this.send(p, id, "create", input);
  }
  private async send(
    p: CertificateActor,
    id: string,
    operation: "create" | "lookup",
    input: Awaited<ReturnType<CertificateOrdersRepository["claim"]>>,
    write = operation === "create",
  ) {
    let binding;
    try {
      binding = this.issuer.binding();
    } catch {
      throw new AppError(
        "service_unavailable",
        503,
        "签发执行器尚未正确配置。",
      );
    }
    for (const key of [
      "issuer_origin",
      "issuer_id",
      "account_url",
      "account_key_sha256",
    ] as const)
      if (binding[key] !== input[key])
        throw new AppError(
          "revision_conflict",
          409,
          "签发实例或账户配置已变化，请使用原绑定核对。",
        );
    let receipt;
    try {
      receipt = await this.issuer.request(operation, input);
    } catch (error) {
      if (!(error instanceof CertificateIssuerError)) throw error;
      return this.repo.read(p, id, write);
    }
    // Save the original factual receipt even if authority changed while waiting.
    // The next write always checks current authority; this grants no continuation.
    if (receipt.state === "order_known")
      await this.repo.recordCreated(id, input.claim_id, receipt.order_url);
    return this.repo.read(p, id, write);
  }
}
