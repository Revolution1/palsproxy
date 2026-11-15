import { PgDNSPreviews } from "../repositories/postgres/dns-previews.ts";
import {
  nodeDNSPreviewInputSchema,
  nodeDNSPreviewSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { NodeConfigService } from "./node-configs.ts";
import { DNSConnectionsService } from "./dns-connections.ts";
import { NodeDNSPreviewsRepository } from "../repositories/node-dns-previews.ts";
import { CloudflareDNS, DNSProviderError } from "../adapters/cloudflare-dns.ts";
import { planDNSChanges } from "../domain/dns-change-plan.ts";
import { canonicalAddresses } from "../domain/node-dns-comparison.ts";
import { AppError } from "./errors.ts";
import { digest } from "./setup.ts";
type Provider = Pick<CloudflareDNS, "authoritySnapshot" | "records">;
type Grant = Awaited<ReturnType<DNSConnectionsService["providerGrant"]>>;
export class NodeDNSPreviewsService {
  readonly repo: Pick<
    NodeDNSPreviewsRepository,
    "authorize" | "save" | "read" | "limit"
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
      throw new AppError("forbidden", 403, "此身份不能管理节点域名。");
    this.env = env;
    this.p = p;
    this.provider = provider;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSPreviews(env, p)
        : new NodeDNSPreviewsRepository(env.DB);
  }
  private ids(machine: string, node: string) {
    if (
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(node).success
    )
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
  }
  read(machine: string, node: string) {
    this.ids(machine, node);
    return this.repo.read(this.p, machine, node);
  }
  async preview(machine: string, nodeId: string, raw: unknown) {
    this.ids(machine, nodeId);
    const parsed = nodeDNSPreviewInputSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "DNS 预览输入无效。");
    const input = {
      ...parsed.data,
      ipv4: canonicalAddresses(parsed.data.ipv4),
      ipv6: canonicalAddresses(parsed.data.ipv6),
    };
    const startedAt = new Date().toISOString(),
      now = Math.floor(Date.now() / 1000);
    await this.repo.authorize(this.p, machine, nodeId, input);
    const { node } = await new NodeConfigService(this.env, this.p).get(
      machine,
      nodeId,
    );
    if (node.revision !== input.node_revision || node.archived_at)
      throw new AppError("revision_conflict", 409, "节点配置已改变。");
    const host = node.settings.server.toLowerCase();
    if (
      !z.hostname().safeParse(host).success ||
      z.ipv4().safeParse(host).success ||
      z.ipv6().safeParse(host).success
    )
      throw new AppError("invalid_input", 400, "托管解析需要节点域名。");
    const grant = await new DNSConnectionsService(
      this.env,
      this.p,
    ).providerGrant(input.connection_id, input.connection_revision);
    if (!grant.names.includes(host))
      throw new AppError("forbidden", 403, "授权不包含节点域名。");
    await this.repo.limit(
      await digest("node-dns-preview:" + this.p.id),
      now,
      60,
      6,
    );
    const provider = this.provider(grant);
    let authority: Awaited<ReturnType<Provider["authoritySnapshot"]>>;
    let plan: Awaited<ReturnType<typeof planDNSChanges>> | null = null;
    try {
      authority = await provider.authoritySnapshot(host);
      if (authority.state === "eligible")
        plan = await planDNSChanges({
          zone_id: grant.zone_id,
          zone_name: grant.zone_name,
          name: host,
          ipv4: input.ipv4,
          ipv6: input.ipv6,
          ttl: input.ttl,
          current: await provider.records(host),
          managed: [],
        });
    } catch (error) {
      if (error instanceof DNSProviderError)
        throw new AppError(
          error.code === "rate_limited"
            ? "rate_limited"
            : "upstream_unavailable",
          error.code === "rate_limited" ? 429 : 503,
          "DNS 服务商检查失败，请稍后重试。",
          true,
        );
      throw error;
    }
    const conflicts =
      authority.state === "blocked"
        ? "reason" in authority
          ? [
              {
                reason: "unsupported_zone" as const,
                name: host,
                record_id: null,
              },
            ]
          : authority.conflicts.map((c) => ({
              reason: "delegation" as const,
              name: c.name,
              record_id: c.id,
            }))
        : (plan?.conflicts ?? []).map((c) => ({ ...c, name: host }));
    const preview = nodeDNSPreviewSchema.parse({
      id: crypto.randomUUID(),
      machine_id: machine,
      node_id: nodeId,
      node_revision: input.node_revision,
      connection_id: input.connection_id,
      connection_revision: input.connection_revision,
      host,
      zone_name: grant.zone_name,
      state: conflicts.length ? "blocked" : "changes",
      conflicts,
      changes: plan?.changes ?? [],
      checked_at: now,
      expires_at: now + 300,
      mode: "initial_binding",
    });
    // Final transaction rechecks live node/grant/principal versions after external I/O.
    await this.repo.save(
      this.p,
      preview,
      input,
      startedAt,
      "fingerprint" in authority ? (authority.fingerprint ?? null) : null,
      plan?.fingerprint ?? null,
    );
    return preview;
  }
}
