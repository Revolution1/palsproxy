import { z } from "@palsproxy/contracts";
import { PgDistribution, groupSchema } from "./distribution.ts";
import type { SourceSharingStore } from "../source-sharing-store.ts";
import type { LimitGroup } from "../distribution.ts";
import type { Principal } from "../../services/principal.ts";
import { AppError } from "../../services/errors.ts";
const snapshotSchema = z.object({
  id: z.string(),
  revision: z.number().int(),
  kind: z.string(),
  status: z.string(),
  distribution_paused: z.number().int(),
  sharing: z.string(),
  audience_state: z.string(),
});
export class PgSourceSharing
  extends PgDistribution
  implements SourceSharingStore
{
  protected override readScope = "sources:share";
  async sharingCall<T>(
    action: "sharing_inspect" | "sharing_save" | "sharing_policy_assert",
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal: p };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        p.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT source_sharing_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), p.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
          "database_feature_unavailable",
        ]),
      })
      .safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "not_found"
            ? 404
            : code === "revision_conflict"
              ? 409
              : code === "invalid_input"
                ? 400
                : 503,
        "来源分享或策略已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "来源分享响应无效。",
      );
    return result.data.data;
  }
  inspect: SourceSharingStore["inspect"] = (p, id, proposal) =>
    this.sharingCall("sharing_inspect", p, { id, proposal }, snapshotSchema);
  save: SourceSharingStore["save"] = async (
    p,
    snapshot,
    proposal,
    group,
    account_groups,
    account_revision,
  ) => {
    await this.sharingCall(
      "sharing_save",
      p,
      {
        id: snapshot.id,
        snapshot,
        proposal,
        group,
        account_groups,
        account_revision,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  assertPolicyPreview: SourceSharingStore["assertPolicyPreview"] = async (
    p,
    id,
    group,
  ) => {
    await this.sharingCall("sharing_policy_assert", p, { id, group }, z.null());
  };
  accountGraph: SourceSharingStore["accountGraph"] = async (roots) => {
    const result = await this.call(
      "distribution_graph",
      { roots },
      z.object({
        rows: z.array(groupSchema.extend({ root: z.string() })).max(10000),
        revision: z.number().int().positive(),
        ready: z.boolean(),
      }),
    );
    const accounts = new Map<string, LimitGroup[]>();
    for (const { root, ...group } of result.rows)
      accounts.set(root, [...(accounts.get(root) ?? []), group]);
    for (const groups of accounts.values()) {
      if (groups.length > 200)
        throw new AppError(
          "storage_unavailable",
          503,
          "账户关联超过当前处理上限。",
        );
      groups.sort((a, b) => a.id.localeCompare(b.id));
    }
    if (roots.some((id) => !accounts.has(id)))
      throw new AppError("revision_conflict", 409, "账户关联已改变。");
    return { accounts, revision: result.revision, ready: result.ready };
  };
}
