import { PgDNSOperations } from "../repositories/postgres/dns-operations.ts";
import { DNSMutationOperationsService } from "./dns-mutation-operations.ts";
import { projectDNSOperation } from "./dns-operation-view.ts";
import {
  dnsOperationRecoverySchema,
  dnsOperationConfirmSchema,
} from "@palsproxy/contracts";
import { idempotent } from "./idempotency.ts";
import { digest } from "./setup.ts";
import { NodeConfigService } from "./node-configs.ts";
import { DNSProviderError } from "../adapters/cloudflare-dns.ts";
import {
  nodeDNSPreviewSchema,
  nodeDNSPreviewInputSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { DNSOperationsRepository } from "../repositories/dns-operations.ts";
import { DNSConnectionsService } from "./dns-connections.ts";
import { CloudflareDNS } from "../adapters/cloudflare-dns.ts";
import { planDNSChanges } from "../domain/dns-change-plan.ts";
import { AppError } from "./errors.ts";
type Grant = Awaited<ReturnType<DNSConnectionsService["providerGrant"]>>;
type Provider = Pick<
  CloudflareDNS,
  "authoritySnapshot" | "records" | "submit" | "recoverCreation"
>;
// Internal application service. HTTP routes must project a safe response and
// preserve the operation ID; no raw record snapshot or credential is a request.
export class DNSOperationsService {
  readonly repo: Pick<
    DNSOperationsRepository,
    | "prepare"
    | "operation"
    | "latest"
    | "authorize"
    | "claimSubmission"
    | "cancelPrepared"
    | "observe"
    | "completeConfirmed"
    | "limit"
    | "receipt"
    | "readReceipt"
    | "cleanReceipts"
  >;
  readonly env: Bindings;
  readonly p: Principal;
  readonly provider: (grant: Grant) => Provider;
  constructor(
    env: Bindings,
    p: Principal,
    provider: (grant: Grant) => Provider = (grant) => new CloudflareDNS(grant),
  ) {
    if (p.kind !== "session" && p.kind !== "key")
      throw new AppError("forbidden", 403, "此身份不能管理节点 DNS。");
    this.env = env;
    this.p = p;
    this.provider = provider;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSOperations(env, p)
        : new DNSOperationsRepository(env.DB);
  }
  private ids(machine: string, node: string) {
    if (
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(node).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
  }
  private safe(op: Awaited<ReturnType<DNSOperationsRepository["operation"]>>) {
    return projectDNSOperation(op);
  }
  private async scoped(machine: string, node: string, id: string) {
    this.ids(machine, node);
    if (!z.uuid().safeParse(id).success)
      throw new AppError("invalid_input", 400, "操作 ID 无效。");
    const op = await this.repo.operation(this.p, id);
    if (op.machine_id !== machine || op.node_id !== node)
      throw new AppError("not_found", 404, "操作不存在或不可访问。");

    return op;
  }
  async latest(machine: string, node: string) {
    this.ids(machine, node);
    await new NodeConfigService(this.env, this.p).get(machine, node);
    const op = await this.repo.latest(this.p, machine, node);
    return { operation: op ? this.safe(op) : null };
  }
  private async run(id: string, revision?: number) {
    try {
      return this.safe(await this.execute(id, revision));
    } catch (error) {
      if (error instanceof DNSProviderError)
        throw new AppError(
          error.code === "rate_limited"
            ? "rate_limited"
            : "upstream_unavailable",
          error.code === "rate_limited" ? 429 : 503,
          "DNS 服务商检查暂不可用，请读取操作状态后重试。",
          true,
        );
      throw error;
    }
  }
  async confirm(machine: string, node: string, input: unknown, key?: string) {
    this.ids(machine, node);
    const parsed = dnsOperationConfirmSchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "DNS 确认输入无效。");
    const result = await idempotent(
      this.env,
      this.repo,
      this.p,
      `POST /machines/${machine}/nodes/${node}/dns-operation`,
      key,
      parsed.data,
      async (prepare) => {
        const id = crypto.randomUUID(),
          response = { id };
        await prepare(response, "dns_operation", id);
        await this.repo.prepare(
          this.p,
          machine,
          node,
          parsed.data.preview_id,
          id,
        );
        return response;
      },
    );
    await this.scoped(machine, node, result.id);
    return this.run(result.id);
  }
  async retry(machine: string, node: string, id: string, revision: number) {
    await this.scoped(machine, node, id);
    if (!Number.isSafeInteger(revision) || revision < 1)
      throw new AppError("invalid_input", 400, "操作版本无效。");
    return this.run(id, revision);
  }
  async cancel(
    machine: string,
    node: string,
    id: string,
    revision: number,
    key?: string,
  ) {
    await this.scoped(machine, node, id);
    if (!Number.isSafeInteger(revision) || revision < 1)
      throw new AppError("invalid_input", 400, "操作版本无效。");
    return idempotent(
      this.env,
      this.repo,
      this.p,
      `POST /machines/${machine}/nodes/${node}/dns-operation/${id}/cancel`,
      key,
      { revision },
      async (prepare) => {
        const response = { ok: true as const };
        await prepare(response, "dns_operation", id);
        await this.repo.cancelPrepared(this.p, id, revision);
        return response;
      },
    );
  }
  async execute(id: string, expectedRevision?: number) {
    z.uuid().parse(id);
    let op = await this.repo.operation(this.p, id);
    if (op.kind !== "create")
      return new DNSMutationOperationsService(this.env, this.p).execute(
        id,
        expectedRevision,
      );
    if (expectedRevision !== undefined && op.revision !== expectedRevision)
      throw new AppError("revision_conflict", 409, "操作状态已变化，请刷新。");
    if (op.state === "confirmed" || op.state === "cancelled") return op;
    await this.repo.limit(
      await digest("dns-operation:" + this.p.id),
      Math.floor(Date.now() / 1000),
      60,
      6,
    );
    const grant = await new DNSConnectionsService(
        this.env,
        this.p,
      ).providerGrant(op.connection_id, op.connection_revision),
      provider = this.provider(grant);
    if (grant.zone_id !== op.zone_id || !grant.names.includes(op.name))
      throw new AppError("forbidden", 403, "DNS 授权范围已改变。");
    const preview = nodeDNSPreviewSchema.parse(JSON.parse(op.preview));
    if (op.state === "prepared") {
      // Perform fresh read-only checks before crossing the durable one-shot boundary.
      const authority = await provider.authoritySnapshot(op.name);
      if (authority.state !== "eligible")
        throw new AppError(
          "revision_conflict",
          409,
          "DNS 区域已变化，请取消并重新预览。",
        );
      const input = nodeDNSPreviewInputSchema.parse(JSON.parse(op.intent));
      const plan = await planDNSChanges({
        zone_id: grant.zone_id,
        zone_name: grant.zone_name,
        name: op.name,
        ipv4: input.ipv4,
        ipv6: input.ipv6,
        ttl: input.ttl,
        current: await provider.records(op.name),
        managed: [],
      });
      if (plan.state !== "changes" || !plan.fingerprint)
        throw new AppError(
          "revision_conflict",
          409,
          "DNS 记录已变化，请取消并重新预览。",
        );
      op = await this.repo.claimSubmission(this.p, id, op.revision, {
        authorityFingerprint: authority.fingerprint,
        recordsFingerprint: plan.fingerprint,
      });
      try {
        await provider.submit(op.name, preview.changes, op.id);
      } catch {
        // A rejection, timeout or malformed response cannot cause another submission.
        // The persisted submitting state survives even if the following read fails.
      }
    }
    return this.recoverRecords(op, provider);
  }
  // Explicit replacement access is used only for reads of the original operation.
  // It can never enter the submission path or replace the original intent.
  async recover(
    machine: string,
    node: string,
    id: string,
    revision: number,
    input: unknown,
  ) {
    const parsed = dnsOperationRecoverySchema.safeParse(input);
    if (!parsed.success || !Number.isSafeInteger(revision) || revision < 1)
      throw new AppError("invalid_input", 400, "恢复授权或操作版本无效。");
    const op = await this.scoped(machine, node, id);
    if (op.kind !== "create")
      return this.safe(
        await new DNSMutationOperationsService(this.env, this.p).recover(
          id,
          revision,
          parsed.data,
        ),
      );
    if (
      op.revision !== revision ||
      !["submitting", "unconfirmed", "conflict"].includes(op.state)
    )
      throw new AppError(
        "revision_conflict",
        409,
        "仅可核对尚未确认的已提交操作，请刷新状态。",
      );
    const recovery = parsed.data;
    await this.repo.authorize(
      this.p,
      machine,
      node,
      {
        ...nodeDNSPreviewInputSchema.parse(JSON.parse(op.intent)),
        ...recovery,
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
    return this.safe(
      await this.recoverRecords(op, this.provider(grant), recovery),
    );
  }
  private async recoverRecords(
    op: Awaited<ReturnType<DNSOperationsRepository["operation"]>>,
    provider: Provider,
    recovery?: z.infer<typeof dnsOperationRecoverySchema>,
  ) {
    const id = op.id,
      preview = nodeDNSPreviewSchema.parse(JSON.parse(op.preview));
    try {
      const authority = await provider.authoritySnapshot(op.name);
      if (
        authority.state !== "eligible" ||
        authority.fingerprint !== op.authority_fingerprint
      ) {
        await this.repo.observe(this.p, id, op.revision, "conflict", recovery);
      } else {
        const result = await provider.recoverCreation(
          op.name,
          op.id,
          preview.changes.map((change) => change.after),
        );
        if (result.state === "confirmed")
          await this.repo.completeConfirmed(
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
      // Persist uncertainty where authority still allows it. If authorization or
      // CAS fails, submitting itself remains an irreversible recovery-only state.
      await this.repo.observe(this.p, id, op.revision, "unconfirmed", recovery);
    }
    return this.repo.operation(this.p, id);
  }
}
