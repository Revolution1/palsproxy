import {PgCertificateTXT} from "../repositories/postgres/certificate-dns.ts";
import {PgCertificateTasks} from "../repositories/postgres/certificate-tasks.ts";
import {PgCertificateOrders} from "../repositories/postgres/certificate-orders.ts";
import {certificateDNSGrant} from "./certificate-dns-grant.ts";
import { CertificateTasksRepository } from "../repositories/certificate-tasks.ts";
import { CloudflareDNS, DNSProviderError } from "../adapters/cloudflare-dns.ts";
import { CertificateIssuer } from "../adapters/certificate-issuer.ts";
import { CertificateDNSPreparationsService } from "./certificate-dns-preparations.ts";
import { CertificateTXTOperationsRepository } from "../repositories/certificate-txt-operations.ts";
import { CertificateOrdersRepository } from "../repositories/certificate-orders.ts";
import { DNSConnectionsService } from "./dns-connections.ts";
import type { Bindings } from "../types.ts";
import type {CertificateActor} from "../domain/certificate-workflow.ts";
import { AppError } from "./errors.ts";

type Provider = Pick<
  CloudflareDNS,
  | "certificateTXTSnapshot"
  | "recoverCertificateTXT"
  | "createCertificateTXT"
  | "deleteCertificateTXT"
>;
type Grant = Awaited<ReturnType<DNSConnectionsService["providerGrant"]>>;
type Operation = Awaited<
  ReturnType<CertificateTXTOperationsRepository["operation"]>
>;
// Internal orchestration. No member response may expose op.receipt/record_json.
export class CertificateTXTOperationsService {
  readonly env: Bindings;
  readonly repo:Pick<CertificateTXTOperationsRepository,"operation"|"prepare"|"authorize"|"claim"|"notRequired"|"recordPresent"|"recordCleaned">;
  readonly issuer: Pick<CertificateIssuer, "binding" | "dns">;
  readonly provider: (grant: Grant) => Provider;
  constructor(
    env: Bindings,
    issuer: Pick<CertificateIssuer, "binding" | "dns"> = new CertificateIssuer(env),
    provider: (grant: Grant) => Provider = (grant) => new CloudflareDNS(grant),
  ) {
    this.env = env;
    this.repo = env.DATABASE_PROVIDER==="postgres"?new PgCertificateTXT(env):new CertificateTXTOperationsRepository(env.DB);
    this.issuer = issuer;
    this.provider = provider;
  }
  private async adapter(p: CertificateActor, op: Operation) {
    const grant = await certificateDNSGrant(this.env,p,
      op.connection_id,
      op.connection_revision,
    );
    if (grant.zone_id !== op.zone_id || !grant.names.includes(op.server_name))
      throw new AppError(
        "revision_conflict",
        409,
        "TXT 区域或域名授权已变化。",
      );
    return this.provider(grant);
  }
  async execute(p: CertificateActor, machine: string, node: string, id: string) {
    const prepared = await new CertificateDNSPreparationsService(
      this.env,
      this.issuer,
    ).prepare(p, machine, node, id);
    if (prepared.receipt.proof.authorization_state === "valid")
      return { state: "not_required" as const };
    const task = await (this.env.DATABASE_PROVIDER==="postgres"?new PgCertificateTasks(this.env):new CertificateTasksRepository(this.env.DB)).read(
      p,
      machine,
      node,
      id,
      true,
    );
    const grant = await certificateDNSGrant(this.env,p,
      task.connection_id,
      task.connection_revision,
    );
    let op = await this.repo.prepare(p, id, grant.zone_id);
    if (op.state !== "prepared") return this.recover(p, machine, node, id);
    const adapter = await this.adapter(p, op);
    const claim = await (this.env.DATABASE_PROVIDER==="postgres"?new PgCertificateOrders(this.env):new CertificateOrdersRepository(this.env.DB)).originalClaim(p, id, true);
    const fresh = await this.issuer.dns(claim, op.receipt.order_url);
    const original = op.receipt.proof;
    if (fresh.proof.authorization_state === "valid")
      return this.repo.notRequired(p, id);
    for (const key of [
      "order_url",
      "authorization_url",
      "challenge_url",
      "name",
      "value",
    ] as const)
      if (fresh.proof[key] !== original[key])
        throw new AppError(
          "revision_conflict",
          409,
          "CA 验证记录已变化，不能替换原 TXT。",
        );
    const observed = await adapter.recoverCertificateTXT(
      op.server_name,
      original.value!,
      id,
    );
    if (observed.state !== "missing")
      throw new AppError(
        "revision_conflict",
        409,
        "DNS 已存在冲突记录，不能接管。",
      );
    op = await this.repo.claim(p, id);
    try {
      await adapter.createCertificateTXT(
        op.server_name,
        original.value!,
        id,
        () => this.repo.authorize(p, id),
      );
    } catch (error) {
      if (!(error instanceof DNSProviderError) && !(error instanceof AppError))
        throw error;
    }
    return this.recover(p, machine, node, id);
  }
  private async scoped(
    p: CertificateActor,
    machine: string,
    node: string,
    id: string,
  ) {
    const op = await this.repo.operation(p, id, true);
    if (op.machine_id !== machine || op.node_id !== node)
      throw new AppError("not_found", 404, "TXT 操作不存在或不可访问。");
    return op;
  }
  async recover(p: CertificateActor, machine: string, node: string, id: string) {
    const op = await this.scoped(p, machine, node, id);
    if (!["submitting", "cleanup_submitting"].includes(op.state)) return op;
    const adapter = await this.adapter(p, op);
    if (op.state === "submitting") {
      const found = await adapter.recoverCertificateTXT(
        op.server_name,
        op.receipt.proof.value!,
        id,
      );
      if (found.state === "found")
        await this.repo.recordPresent(id, found.record);
    } else {
      const snapshot = await adapter.certificateTXTSnapshot(op.server_name, id);
      if (!snapshot.records.some((row) => row.id === op.record!.id))
        await this.repo.recordCleaned(id);
    }
    return this.repo.operation(p, id, true);
  }
  async cleanup(p: CertificateActor, machine: string, node: string, id: string) {
    let op = await this.scoped(p, machine, node, id);
    if (op.state === "cleanup_submitting" || op.state === "cleaned")
      return this.recover(p, machine, node, id);
    if (op.state !== "present" || !op.record)
      throw new AppError(
        "revision_conflict",
        409,
        "尚未确认原 TXT 记录，不能清理。",
      );
    const adapter = await this.adapter(p, op);
    op = await this.repo.claim(p, id, true);
    try {
      await adapter.deleteCertificateTXT(
        op.server_name,
        op.receipt.proof.value!,
        id,
        op.record,
        () => this.repo.authorize(p, id, true),
      );
    } catch (error) {
      if (!(error instanceof DNSProviderError) && !(error instanceof AppError))
        throw error;
    }
    return this.recover(p, machine, node, id);
  }
}
