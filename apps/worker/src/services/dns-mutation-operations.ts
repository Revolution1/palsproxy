import { PgDNSOperations } from "../repositories/postgres/dns-operations.ts";
import { dnsOperationRecoverySchema, z } from "@palsproxy/contracts";
import { DNSMutationOperationsRepository } from "../repositories/dns-mutation-operations.ts";
import { DNSConnectionsService } from "./dns-connections.ts";
import { CloudflareDNS } from "../adapters/cloudflare-dns.ts";
import { dnsMutationPreviewInputSchema } from "../domain/dns-mutation-preview.ts";
import { parseDNSMutation } from "../domain/dns-mutation-recovery.ts";
import { planDNSChanges } from "../domain/dns-change-plan.ts";
import { AppError } from "./errors.ts";
import { digest } from "./setup.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
type Grant = Awaited<ReturnType<DNSConnectionsService["providerGrant"]>>;
type Provider = Pick<
  CloudflareDNS,
  "authoritySnapshot" | "records" | "submit" | "recoverMutation"
>;
// Internal executor; HTTP must expose a separate safe projection, never this row.
export class DNSMutationOperationsService {
  readonly env: Bindings;
  readonly p: Principal;
  readonly repo: Pick<
    DNSMutationOperationsRepository,
    | "prepareMutation"
    | "operation"
    | "authorize"
    | "claimSubmission"
    | "observe"
    | "completeMutation"
    | "limit"
    | "receipt"
    | "readReceipt"
    | "cleanReceipts"
  >;
  readonly provider: (grant: Grant) => Provider;
  constructor(
    env: Bindings,
    p: Principal,
    provider: (grant: Grant) => Provider = (grant) => new CloudflareDNS(grant),
  ) {
    if (p.kind !== "session" && p.kind !== "key")
      throw new AppError("forbidden", 403, "此身份不能管理 DNS 变更。");
    this.env = env;
    this.p = p;
    this.provider = provider;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSOperations(env, p)
        : new DNSMutationOperationsRepository(env.DB);
  }
  async execute(id: string, revision?: number) {
    z.uuid().parse(id);
    let op = await this.repo.operation(this.p, id);
    if (op.kind === "create" || !op.mutation)
      throw new AppError("revision_conflict", 409, "不是绑定变更操作。");
    if (revision !== undefined && revision !== op.revision)
      throw new AppError("revision_conflict", 409, "操作状态已改变。");
    if (op.state === "confirmed" || op.state === "cancelled") return op;
    const input = dnsMutationPreviewInputSchema.parse(JSON.parse(op.intent)),
      mutation = parseDNSMutation(JSON.parse(op.mutation));
    await this.repo.limit(
      await digest("dns-operation:" + this.p.id),
      Math.floor(Date.now() / 1000),
      60,
      6,
    );
    const grant = await new DNSConnectionsService(
      this.env,
      this.p,
    ).providerGrant(op.connection_id, op.connection_revision);
    if (grant.zone_id !== op.zone_id || !grant.names.includes(op.name))
      throw new AppError("forbidden", 403, "DNS 授权范围已改变。");
    const provider = this.provider(grant);
    if (op.state === "prepared") {
      const authority = await provider.authoritySnapshot(op.name);
      if (authority.state !== "eligible")
        throw new AppError(
          "revision_conflict",
          409,
          "DNS 区域已变化，请重新预览。",
        );
      const plan = await planDNSChanges({
        zone_id: grant.zone_id,
        zone_name: grant.zone_name,
        name: op.name,
        managed: mutation.managed,
        current: await provider.records(op.name),
        ...(input.action === "delete"
          ? { mode: "delete", ipv4: [], ipv6: [], ttl: 1 }
          : { ipv4: input.ipv4, ipv6: input.ipv6, ttl: input.ttl }),
      });
      if (plan.state !== "changes" || !plan.fingerprint)
        throw new AppError(
          "revision_conflict",
          409,
          "DNS 记录已变化，请重新预览。",
        );
      op = await this.repo.claimSubmission(this.p, id, op.revision, {
        authorityFingerprint: authority.fingerprint,
        recordsFingerprint: plan.fingerprint,
      });
      try {
        await provider.submit(op.name, mutation.changes, op.id);
      } catch {
        /* Outcome remains unknown until read-back, never resubmit. */
      }
    }
    return this.recoverRecords(op, provider);
  }
  async recover(id: string, revision: number, raw: unknown) {
    const recovery = dnsOperationRecoverySchema.parse(raw);
    const op = await this.repo.operation(this.p, id);
    if (
      op.kind === "create" ||
      op.revision !== revision ||
      !["submitting", "unconfirmed", "conflict"].includes(op.state)
    )
      throw new AppError("revision_conflict", 409, "操作状态已改变。");
    const input = dnsMutationPreviewInputSchema.parse(JSON.parse(op.intent));
    await this.repo.authorize(
      this.p,
      op.machine_id,
      op.node_id,
      {
        ...input,
        ...recovery,
        ipv4: [],
        ipv6: [],
        ttl: 1,
      },
      true,
    );
    const grant = await new DNSConnectionsService(
      this.env,
      this.p,
    ).providerGrant(recovery.connection_id, recovery.connection_revision);
    if (grant.zone_id !== op.zone_id || !grant.names.includes(op.name))
      throw new AppError("forbidden", 403, "恢复授权必须包含原始区域与域名。");
    await this.repo.limit(
      await digest("dns-operation:" + this.p.id),
      Math.floor(Date.now() / 1000),
      60,
      6,
    );
    return this.recoverRecords(op, this.provider(grant), recovery);
  }
  private async recoverRecords(
    op: Awaited<ReturnType<DNSMutationOperationsRepository["operation"]>>,
    provider: Provider,
    recovery?: z.infer<typeof dnsOperationRecoverySchema>,
  ) {
    const id = op.id,
      mutation = parseDNSMutation(JSON.parse(op.mutation!));
    try {
      const authority = await provider.authoritySnapshot(op.name);
      if (
        authority.state !== "eligible" ||
        authority.fingerprint !== op.authority_fingerprint
      )
        await this.repo.observe(this.p, id, op.revision, "conflict", recovery);
      else {
        const result = await provider.recoverMutation(op.name, op.id, mutation);
        if (result.state === "confirmed")
          await this.repo.completeMutation(
            this.p,
            id,
            op.revision,
            result.records,
            recovery,
          );
        else
          await this.repo.observe(
            this.p,
            id,
            op.revision,
            result.state,
            recovery,
          );
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      await this.repo.observe(this.p, id, op.revision, "unconfirmed", recovery);
    }
    return this.repo.operation(this.p, id);
  }
}
