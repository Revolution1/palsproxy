import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { SiteDNSRepository, SiteDNSTask } from "../site-dns.ts";
import { AppError } from "../../services/errors.ts";
const actions = [
  "site_dns_pending",
  "site_dns_cleanup_candidates",
  "site_dns_authorized",
  "site_dns_attempted",
  "site_dns_activate",
  "site_dns_claim",
  "site_dns_claim_update",
  "site_dns_finish",
  "site_dns_claim_cleanup",
  "site_dns_finish_cleanup",
] as const;
const cleanupRow = z.object({
  node_id: z.string(),
  name: z.string(),
  binding_id: z.string(),
  instance_id: z.string(),
  zone_id: z.string(),
  zone_name: z.string(),
  records: z.string(),
  state: z.string(),
  revision: z.number(),
  cleanup_id: z.string().nullable(),
});
const pendingRow = cleanupRow
  .omit({ cleanup_id: true })
  .extend({
    id: z.string(),
    state: z.enum(["waiting_address", "pending", "submitting", "unconfirmed"]),
    expectation_revision: z.number().nullable(),
    operation_kind: z.enum(["create", "update"]),
    operation_id: z.string().nullable(),
    ipv4: z.string(),
    ipv6: z.string(),
    intent: z.string(),
    authority_fingerprint: z.string().nullable(),
  });
export class PgSiteDNS {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action: (typeof actions)[number],
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(action, input, z.unknown());
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT site_dns_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "自动域名状态响应无效。",
      );
    return parsed.data.data;
  }
  cleanupCandidates: SiteDNSRepository["cleanupCandidates"] = async (
    instance,
    zone,
    limit = 10,
  ) =>
    this.call(
      "site_dns_cleanup_candidates",
      { instance, zone, limit },
      z.array(cleanupRow),
    );
  pending: SiteDNSRepository["pending"] = async (
    instance,
    zone,
    limit = 10,
  ) => {
    const rows = await this.call(
      "site_dns_pending",
      { instance, zone, limit },
      z.array(pendingRow),
    );
    return rows.map((row) => ({
      ...row,
      intent: JSON.parse(row.intent),
      ipv4: z.array(z.ipv4()).parse(JSON.parse(row.ipv4)),
      ipv6: z.array(z.ipv6()).parse(JSON.parse(row.ipv6)),
    })) as SiteDNSTask[];
  };
  attempted: SiteDNSRepository["attempted"] = async (task) => {
    await this.call(
      "site_dns_attempted",
      { node_id: task.node_id, attempted_at: Date.now() },
      z.boolean(),
    );
  };
  activate: SiteDNSRepository["activate"] = async (task) =>
    this.call(
      "site_dns_activate",
      { node_id: task.node_id, revision: task.revision },
      z.boolean(),
    );
  claim: SiteDNSRepository["claim"] = async (task, intent, fingerprint) =>
    this.call(
      "site_dns_claim",
      {
        node_id: task.node_id,
        revision: task.revision,
        expectation_revision: task.expectation_revision,
        intent,
        fingerprint,
      },
      z.boolean(),
    );
  claimUpdate: SiteDNSRepository["claimUpdate"] = async (task, intent) =>
    this.call(
      "site_dns_claim_update",
      { node_id: task.node_id, revision: task.revision, intent },
      z.boolean(),
    );
  authorized: SiteDNSRepository["authorized"] = async (task) =>
    this.call("site_dns_authorized", { node_id: task.node_id }, z.boolean());
  finish: SiteDNSRepository["finish"] = async (task, state, records) => {
    await this.call(
      "site_dns_finish",
      { node_id: task.node_id, revision: task.revision, state, records },
      z.boolean(),
    );
  };
  claimCleanup: SiteDNSRepository["claimCleanup"] = async (
    node_id,
    revision,
    cleanup_id,
  ) =>
    this.call(
      "site_dns_claim_cleanup",
      { node_id, revision, cleanup_id },
      z.boolean(),
    );
  finishCleanup: SiteDNSRepository["finishCleanup"] = async (
    node_id,
    revision,
    state,
  ) => {
    await this.call(
      "site_dns_finish_cleanup",
      { node_id, revision, state },
      z.boolean(),
    );
  };
}
