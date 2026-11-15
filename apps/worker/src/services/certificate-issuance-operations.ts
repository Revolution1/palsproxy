import {PgCertificateIssuance} from "../repositories/postgres/certificate-finalization.ts";
import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import {PgCertificateOrders} from "../repositories/postgres/certificate-orders.ts";
import {
  CertificateIssuer,
  CertificateIssuerError,
  CertificateIssuerClaimMissing,
} from "../adapters/certificate-issuer.ts";
import { CertificateIssuanceOperationsRepository } from "../repositories/certificate-issuance-operations.ts";
import { CertificateOrdersRepository } from "../repositories/certificate-orders.ts";
import { CertificateTasksRepository } from "../repositories/certificate-tasks.ts";
import type { Bindings } from "../types.ts";
import type {CertificateActor} from "../domain/certificate-workflow.ts";
import { AppError } from "./errors.ts";
// Internal shared workflow. Public entry points must project safe task state.
export class CertificateIssuanceOperationsService {
  readonly repo:Pick<CertificateIssuanceOperationsRepository,"read"|"prepare"|"claim"|"authorizeRetry"|"recordIssued">;
  readonly orders:Pick<CertificateOrdersRepository,"originalClaim">;
  readonly tasks:Pick<CertificateTasksRepository,"read">;
  readonly issuer: Pick<CertificateIssuer, "binding" | "issuance">;
  constructor(env: Bindings, issuer: Pick<CertificateIssuer, "binding" | "issuance"> = new CertificateIssuer(env)) {
    this.issuer = issuer;
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgCertificateIssuance(env):new CertificateIssuanceOperationsRepository(env.DB);
    this.orders = env.DATABASE_PROVIDER==="postgres"?new PgCertificateOrders(env):new CertificateOrdersRepository(env.DB);
    this.tasks = env.DATABASE_PROVIDER==="postgres"?new PgCertificateTasks(env):new CertificateTasksRepository(env.DB);
  }
  async execute(
    p: CertificateActor,
    machine: string,
    node: string,
    id: string,
    action: "read" | "start" | "recover" | "retry",
  ) {
    const write = action === "start" || action === "retry";
    await this.tasks.read(p, machine, node, id, write);
    if (action === "read") return this.repo.read(p, id);
    let state;
    try {
      state = await this.repo.read(p, id, write);
    } catch (error) {
      if (
        action !== "start" ||
        !(error instanceof AppError) ||
        error.code !== "not_found"
      )
        throw error;
      state = await this.repo.prepare(p, id);
    }
    if (
      state.state === "issued" ||
      (action === "recover" && state.state === "prepared")
    )
      return state;
    const input = await this.orders.originalClaim(p, id, write);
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
      if (input[key] !== binding[key])
        throw new AppError(
          "revision_conflict",
          409,
          "签发实例或账户已变化，请核对原实例。",
        );
    let operation: "issue" | "issue-recover";
    if (state.state === "prepared") {
      await this.repo.claim(p, id);
      operation = "issue";
    } else operation = action === "retry" ? "issue" : "issue-recover";
    // A new dispatch always rechecks live authority after claiming. Recovery only reads CA facts.
    if (operation === "issue") await this.repo.authorizeRetry(p, id);
    try {
      const receipt = await this.issuer.issuance(
        operation,
        input,
        state.order_url,
      );
      if (receipt.issuance_state === "issued")
        await this.repo.recordIssued(id, receipt);
    } catch (error) {
      if (error instanceof CertificateIssuerClaimMissing && operation === "issue-recover" && write) {
        // The authenticated issuer has no durable finalize claim. Revalidate live
        // authority before replaying the SAME intent; issuer persistence prevents
        // duplicate finalization even if another caller wins this race.
        await this.repo.authorizeRetry(p, id);
        const receipt = await this.issuer.issuance("issue", input, state.order_url);
        if (receipt.issuance_state === "issued") await this.repo.recordIssued(id, receipt);
      } else
      if (!(error instanceof CertificateIssuerError)) throw error;
    }
    return this.repo.read(p, id, write);
  }
}
