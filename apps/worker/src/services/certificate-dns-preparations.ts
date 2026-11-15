import {PgCertificateDNSPreparations} from "../repositories/postgres/certificate-dns.ts";
import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import {PgCertificateOrders} from "../repositories/postgres/certificate-orders.ts";
import {
  CertificateIssuer,
  CertificateIssuerError,
} from "../adapters/certificate-issuer.ts";
import { CertificateOrdersRepository } from "../repositories/certificate-orders.ts";
import { CertificateTasksRepository } from "../repositories/certificate-tasks.ts";
import { CertificateDNSPreparationsRepository } from "../repositories/certificate-dns-preparations.ts";
import type { Bindings } from "../types.ts";
import type {CertificateActor} from "../domain/certificate-workflow.ts";
import { AppError } from "./errors.ts";

// Preparation only. Later provider writes must refresh CA evidence and recheck
// current authority; this retained initial observation is not fresh DNS proof.
export class CertificateDNSPreparationsService {
  readonly repo:Pick<CertificateDNSPreparationsRepository,"read"|"prepare">;
  readonly orders:Pick<CertificateOrdersRepository,"read"|"originalClaim">;
  readonly tasks:Pick<CertificateTasksRepository,"read">;
  readonly issuer: Pick<CertificateIssuer, "binding" | "dns">;
  constructor(env: Bindings, issuer: Pick<CertificateIssuer, "binding" | "dns"> = new CertificateIssuer(env)) {
    this.issuer = issuer;
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgCertificateDNSPreparations(env):new CertificateDNSPreparationsRepository(env.DB);
    this.orders = env.DATABASE_PROVIDER==="postgres"?new PgCertificateOrders(env):new CertificateOrdersRepository(env.DB);
    this.tasks = env.DATABASE_PROVIDER==="postgres"?new PgCertificateTasks(env):new CertificateTasksRepository(env.DB);
  }
  async prepare(p: CertificateActor, machine: string, node: string, id: string) {
    await this.tasks.read(p, machine, node, id, true);
    const claim = await this.orders.originalClaim(p, id, true);
    const existing = await this.repo.read(p, id);
    if (existing) return existing;
    const order = await this.orders.read(p, id, true);
    if (order.state !== "order_known" || !order.order_url)
      throw new AppError("revision_conflict", 409, "原证书订单结果尚未确认。");
    let receipt;
    try {
      receipt = await this.issuer.dns(claim, order.order_url);
    } catch (error) {
      if (!(error instanceof CertificateIssuerError)) throw error;
      throw new AppError(
        "service_unavailable",
        503,
        "暂时无法核对原订单的 DNS 验证信息。",
      );
    }
    // Atomic current authority and original-order checks after the network wait.
    return this.repo.prepare(p, id, receipt);
  }
}
