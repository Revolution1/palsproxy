import {PgCertificateChallenge} from "../repositories/postgres/certificate-finalization.ts";
import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import {PgCertificateOrders} from "../repositories/postgres/certificate-orders.ts";
import {
  CertificateIssuer,
  CertificateIssuerError,
} from "../adapters/certificate-issuer.ts";
import { CertificateChallengeOperationsRepository } from "../repositories/certificate-challenge-operations.ts";
import { CertificateOrdersRepository } from "../repositories/certificate-orders.ts";
import { CertificateTasksRepository } from "../repositories/certificate-tasks.ts";
import type { Bindings } from "../types.ts";
import type {CertificateActor} from "../domain/certificate-workflow.ts";
import { AppError } from "./errors.ts";
type Operation = Awaited<
  ReturnType<CertificateChallengeOperationsRepository["read"]>
>;
// Internal business workflow. No route may expose its original proof/claim payloads.
export class CertificateChallengeOperationsService {
  readonly repo:Pick<CertificateChallengeOperationsRepository,"read"|"prepare"|"claim"|"authorizeRetry"|"recordAcceptance"|"recordValid"|"recordFailed">;
  readonly orders:Pick<CertificateOrdersRepository,"originalClaim">;
  readonly tasks:Pick<CertificateTasksRepository,"read">;
  readonly issuer: Pick<CertificateIssuer, "binding" | "visibility" | "challenge" | "authorization">;
  constructor(env: Bindings, issuer: Pick<CertificateIssuer, "binding" | "visibility" | "challenge" | "authorization"> = new CertificateIssuer(env)) {
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgCertificateChallenge(env):new CertificateChallengeOperationsRepository(env.DB);
    this.orders = env.DATABASE_PROVIDER==="postgres"?new PgCertificateOrders(env):new CertificateOrdersRepository(env.DB);
    this.tasks = env.DATABASE_PROVIDER==="postgres"?new PgCertificateTasks(env):new CertificateTasksRepository(env.DB);
    this.issuer = issuer;
  }
  private async scope(
    p: CertificateActor,
    machine: string,
    node: string,
    id: string,
    write: boolean,
  ) {
    await this.tasks.read(p, machine, node, id, write);
  }
  private async input(p: CertificateActor, id: string, write: boolean, op: Operation) {
    const claim = await this.orders.originalClaim(p, id, write);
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
      if (binding[key] !== claim[key])
        throw new AppError(
          "revision_conflict",
          409,
          "签发实例或账户已变化，须核对原实例。",
        );
    return { ...claim, proof: op.receipt.proof };
  }
  private async preflight(p: CertificateActor, id: string, op: Operation) {
    const input = await this.input(p, id, true, op);
    // The adapter accepts a plain order claim; proof is separately pinned below.
    const { proof, ...claim } = input;
    const observed = await this.issuer.visibility(claim, op.receipt.order_url);
    if (observed.proof.authorization_state === "valid") {
      const { visibility, ...receipt } = observed;
      await this.repo.recordValid(id, receipt);
      return null;
    }
    if (JSON.stringify(observed.proof) !== JSON.stringify(proof))
      throw new AppError(
        "revision_conflict",
        409,
        "CA 验证记录已变化，不能提交原挑战。",
      );
    const v = observed.visibility,
      age = Math.floor(Date.now() / 1000) - v.observed_at;
    if (
      v.state !== "visible" ||
      v.ttl <= 0 ||
      age < 0 ||
      age >= Math.min(v.ttl, 60)
    )
      throw new AppError(
        "revision_conflict",
        409,
        "公共 DNS 尚未看到有效的原 TXT，请稍后核对。",
      );
    return input;
  }
  async start(p: CertificateActor, machine: string, node: string, id: string) {
    await this.scope(p, machine, node, id, true);
    let op: Operation;
    try {
      op = await this.repo.read(p, id, true);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "not_found")
        throw error;
      op = await this.repo.prepare(p, id);
    }
    if (["authorization_valid", "authorization_failed"].includes(op.state))
      return op;
    if (op.state !== "prepared") return this.reconcile(p, id, true);
    const input = await this.preflight(p, id, op);
    if (!input) return this.repo.read(p, id, true);
    await this.repo.claim(p, id);
    return this.submit(p, id, input);
  }
  async retry(p: CertificateActor, machine: string, node: string, id: string) {
    await this.scope(p, machine, node, id, true);
    const op = await this.repo.read(p, id, true);
    if (op.state === "prepared") return this.start(p, machine, node, id);
    if (op.state !== "submitted") return op;
    await this.repo.authorizeRetry(p, id);
    const input = await this.preflight(p, id, op);
    if (!input) return this.repo.read(p, id, true);
    return this.submit(p, id, input);
  }
  private async submit(
    p: CertificateActor,
    id: string,
    input: Awaited<ReturnType<CertificateChallengeOperationsService["input"]>>,
  ) {
    await this.repo.authorizeRetry(p, id);
    try {
      const receipt = await this.issuer.challenge("accept", input);
      await this.repo.recordAcceptance(id, receipt);
    } catch (error) {
      if (!(error instanceof CertificateIssuerError)) throw error;
    }
    return this.repo.read(p, id, true);
  }
  async recover(p: CertificateActor, machine: string, node: string, id: string) {
    await this.scope(p, machine, node, id, false);
    return this.reconcile(p, id, false);
  }
  private async reconcile(p: CertificateActor, id: string, write: boolean) {
    const op = await this.repo.read(p, id, write);
    if (["authorization_valid", "authorization_failed"].includes(op.state))
      return op;
    const input = await this.input(p, id, write, op);
    if (op.state !== "prepared") {
      try {
        await this.repo.recordAcceptance(
          id,
          await this.issuer.challenge("lookup", input),
        );
      } catch (error) {
        if (!(error instanceof CertificateIssuerError)) throw error;
      }
    }
    const { proof, ...claim } = input;
    try {
      const observation = await this.issuer.authorization(
        claim,
        op.receipt.order_url,
      );
      if (observation.authorization.state === "failed")
        await this.repo.recordFailed(id, observation);
      else if (observation.authorization.state === "valid") {
        const { authorization, ...receipt } = observation;
        const {
          order_state,
          authorization_state,
          order_expires_at,
          authorization_expires_at,
          observed_at,
          state,
          reason,
          ...intent
        } = authorization;
        await this.repo.recordValid(id, {
          ...receipt,
          proof: { ...intent, authorization_state: "valid" },
        });
      }
    } catch (error) {
      if (!(error instanceof CertificateIssuerError)) throw error;
    }
    return this.repo.read(p, id, write);
  }
}
