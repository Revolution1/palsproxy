import { PgDNSPreviews } from "../repositories/postgres/dns-previews.ts";
import { z } from "@palsproxy/contracts";
import { dnsMutationPreviewInputSchema } from "../domain/dns-mutation-preview.ts";
import { parseDNSMutation } from "../domain/dns-mutation-recovery.ts";
import {
  planDNSChanges,
  dnsChangeInputSchema,
} from "../domain/dns-change-plan.ts";
import { DNSMutationPreviewsRepository } from "../repositories/dns-mutation-previews.ts";
import { DNSConnectionsService } from "./dns-connections.ts";
import { NodeConfigService } from "./node-configs.ts";
import { CloudflareDNS, DNSProviderError } from "../adapters/cloudflare-dns.ts";
import { AppError } from "./errors.ts";
import { digest } from "./setup.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
type Provider = Pick<CloudflareDNS, "records" | "authoritySnapshot">;
type Grant = Awaited<ReturnType<DNSConnectionsService["providerGrant"]>>;
// Internal preview service; no provider writes and no public capability yet.
export class DNSMutationPreviewsService {
  readonly repo: Pick<
    DNSMutationPreviewsRepository,
    "context" | "saveMutation" | "readMutation" | "limit"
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
      throw new AppError("forbidden", 403, "此身份不能管理 DNS 绑定。");
    this.env = env;
    this.p = p;
    this.provider = provider;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgDNSPreviews(env, p)
        : new DNSMutationPreviewsRepository(env.DB);
  }
  async preview(machine: string, nodeId: string, raw: unknown) {
    const parsed = dnsMutationPreviewInputSchema.safeParse(raw);
    if (
      !parsed.success ||
      !z.uuid().safeParse(machine).success ||
      !z.uuid().safeParse(nodeId).success
    )
      throw new AppError("invalid_input", 400, "DNS 变更预览输入无效。");
    const input = parsed.data,
      startedAt = new Date().toISOString(),
      now = Math.floor(Date.now() / 1000);
    const binding = await this.repo.context(this.p, machine, nodeId, input);
    const { node } = await new NodeConfigService(this.env, this.p).get(
      machine,
      nodeId,
    );
    // Deletion still targets the old binding after a node hostname change.
    if (
      input.action === "update" &&
      node.settings.server.toLowerCase() !== binding.name
    )
      throw new AppError(
        "revision_conflict",
        409,
        "节点域名与当前绑定不同，请先处理原绑定。",
      );
    const grant = await new DNSConnectionsService(
      this.env,
      this.p,
    ).providerGrant(input.connection_id, input.connection_revision);
    await this.repo.limit(
      await digest("node-dns-mutation-preview:" + this.p.id),
      now,
      60,
      6,
    );
    const managed = z
      .array(dnsChangeInputSchema.shape.current.element)
      .min(1)
      .max(32)
      .parse(JSON.parse(binding.records));
    const provider = this.provider(grant);
    let authority: Awaited<ReturnType<Provider["authoritySnapshot"]>>;
    let plan: Awaited<ReturnType<typeof planDNSChanges>> | null = null;
    try {
      authority = await provider.authoritySnapshot(binding.name);
      if (authority.state === "eligible")
        plan = await planDNSChanges({
          zone_id: binding.zone_id,
          zone_name: grant.zone_name,
          name: binding.name,
          managed,
          current: await provider.records(binding.name),
          ...(input.action === "delete"
            ? { mode: "delete", ipv4: [], ipv6: [], ttl: 1 }
            : { ipv4: input.ipv4, ipv6: input.ipv6, ttl: input.ttl }),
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
    const mutation =
      plan?.state === "changes"
        ? parseDNSMutation({
            name: binding.name,
            managed,
            changes: plan.changes,
          })
        : null;
    const preview = {
      id: crypto.randomUUID(),
      machine_id: machine,
      node_id: nodeId,
      ...input,
      host: binding.name,
      state: authority.state === "blocked" ? "blocked" : plan!.state,
      changes: plan?.changes ?? [],
      conflicts: authority.state === "blocked" ? authority : plan!.conflicts,
      checked_at: now,
      expires_at: now + 300,
    };
    await this.repo.saveMutation(this.p, machine, nodeId, input, {
      id: preview.id,
      started_at: startedAt,
      expires_at: preview.expires_at,
      preview,
      intent: { input, mutation },
      authority:
        "fingerprint" in authority ? (authority.fingerprint ?? null) : null,
      records: plan?.fingerprint ?? null,
    });
    return preview;
  }
}
