import { z, subscriptionDefaultTargetSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { Receipt } from "../../services/idempotency.ts";
import type { SubscriptionStore } from "../subscription-store.ts";
import { databaseLimitsSchema } from "../../database/config.ts";
import { AppError } from "../../services/errors.ts";
const integer = z.number().int().safe();
export const rowSchema = z.object({
  id: z.string(),
  owner_id: z.string(),
  name: z.string(),
  inputs: z.string(),
  routing: z.string().nullable().optional(),
  target: subscriptionDefaultTargetSchema,
  status: z.enum(["active", "paused"]),
  revision: integer,
  token_hash: z.string(),
  sealed_token: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  quota_meter:z.string().nullish(), quota_policy:z.string().nullish(),
  record: z.string().nullable().optional(),
  template_recipe_id: z.string().nullable().optional(),
  template_version: integer.nullable().optional(),
  script_recipe_id: z.string().nullable().optional(),
  script_version: integer.nullable().optional(),
  template_params: z.string().nullable().optional(),
  script_params: z.string().nullable().optional(),
  base_node_count: integer.nullable().optional(),
  base_generated_at: z.string().nullable().optional(),
  default_link_label: z.string().optional(),
  default_link_status: z.enum(["active", "paused"]).optional(),
  default_link_last_download_at: integer.nullable().optional(),
  link_count: integer.optional(),
});
export const historySchema = z.object({
  id: z.string(),
  subscription_id: z.string(),
  owner_id: z.string(),
  actor_id: z.string().nullable(),
  action: z.enum(["created", "updated", "restored", "baseline"]),
  revision: integer,
  created_at: z.string(),
  node_count: integer.nullable(),
  spec_ciphertext: z.string(),
  restored_from: z.string().nullable(),
  output_ciphertext: z.string().nullable().optional(),
  node_changes: z.string().nullable().optional(),
});
export const receiptSchema = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.enum([
    "subscription",
    "subscription_restore",
    "subscription_generation",
    "subscription_link",
  ]),
  resource_id: z.string(),
  response_json: z.string().nullable(),
  response_sealed: z.string().nullable(),
  created_at: integer,
  expires_at: integer,
  available: integer,
});
export type SubscriptionAction =
  | "subscription_source_updates"
  | "subscription_recipe_targets"
  | "subscription_apply_recipe"
  | "generation_request"
  | "generation_request_receipt"
  | "generation_request_clean"
  | "subscription_links_list"
  | "subscription_links_get"
  | "subscription_links_verify"
  | "subscription_links_create"
  | "subscription_links_rename"
  | "subscription_links_status"
  | "subscription_links_receipt"
  | "subscription_links_clean"
  | "subscription_history_read"
  | "subscription_history_assert"
  | "subscription_failures"
  | "subscription_failure_record"
  | "subscription_list"
  | "subscription_read"
  | "subscription_owned"
  | "subscription_history_latest"
  | "subscription_create"
  | "subscription_adjust"
  | "subscription_update"
  | "subscription_remove"
  | "subscription_status"
  | "subscription_rotate"
  | "subscription_assert_link"
  | "subscription_receipt"
  | "subscription_clean_receipts";
export class PgSubscriptions implements SubscriptionStore {
  readonly env: Bindings;
  readonly p: Principal;
  receipt?: Receipt;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async call<T>(
    action: SubscriptionAction,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    p = this.p,
  ): Promise<T> {
    const payload = { ...input, principal: p };
    let raw: unknown;
    try {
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
                action === "subscription_apply_recipe" || action === "subscription_recipe_targets"
                  ? "SELECT subscription_apply_recipe_v1($1,$2::jsonb,$3) AS result"
                  : action === "subscription_source_updates"
                  ? "SELECT subscription_source_updates_v1($1,$2::jsonb,$3) AS result"
                  : action.startsWith("generation_request")
                    ? "SELECT subscription_generation_request_v1($1,$2::jsonb,$3) AS result"
                    : action.startsWith("subscription_links_")
                      ? "SELECT subscription_links_v1($1,$2::jsonb,$3) AS result"
                      : "SELECT subscription_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), p.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      if ((error as { sqlstate?: string }).sqlstate === "23505")
        throw new AppError("revision_conflict", 409, "订阅或请求已改变。");
      throw error;
    }
    const failure = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
          "database_feature_unavailable",
          "usage_resource_limit",
          "usage_content_limit",
          "subscription_node_full",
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
            : code === "invalid_input"
              ? 400
              : code === "database_feature_unavailable"
                ? 503
                : 409,
        "订阅、来源或权限已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError("database_operation_failed", 503, "订阅响应无效。");
    return result.data.data;
  }
  readOwned: SubscriptionStore["readOwned"] = async (p, cursor, id) =>
    (
      await this.call(
        "subscription_read",
        { cursor, id },
        z.object({ rows: z.array(rowSchema), total: integer }),
        p,
      )
    ).rows;
  getOwned: SubscriptionStore["getOwned"] = async (owner, id) => {
    if (owner !== this.p.id) return null;
    try {
      return await this.call("subscription_owned", { id }, rowSchema);
    } catch (e) {
      if (e instanceof AppError && e.code === "not_found") return null;
      throw e;
    }
  };
  listFiltered: SubscriptionStore["listFiltered"] = (p, cursor, filters) =>
    this.call(
      "subscription_list",
      { cursor, filters },
      z.object({ rows: z.array(rowSchema), total: integer }),
      p,
    );
  latestHistory: SubscriptionStore["latestHistory"] = (owner, id) => {
    if (owner !== this.p.id)
      throw new AppError("forbidden", 403, "订阅不可访问。");
    return this.call(
      "subscription_history_latest",
      { id },
      historySchema.nullable(),
    );
  };
  create: SubscriptionStore["create"] = async (p, row, checks, history) => {
    await this.call(
      "subscription_create",
      {
        id: row.id,
        row,
        checks,
        history,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
      p,
    );
  };
  adjust:SubscriptionStore["adjust"]=async(p,id,revision,expected,policy)=>{
    await this.call("subscription_adjust",{id,revision,expected,policy,receipt:this.receipt,audit_id:crypto.randomUUID()},z.null(),p);
  };
  update: SubscriptionStore["update"] = async (p, id, revision, input, checks, summary, history) => {
    await this.call(
      "subscription_update",
      { id, revision, input, checks, summary, history, receipt: this.receipt, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
  applicationTargets: SubscriptionStore["applicationTargets"] = (p, application) =>
    this.call("subscription_recipe_targets", { application }, z.array(rowSchema.pick({
      id: true, name: true, status: true, revision: true,
    })), p);
  applyRecipe: SubscriptionStore["applyRecipe"] = async (p, application, changes) => {
    await this.call("subscription_apply_recipe", {
      application,
      changes: changes.map((change) => ({ ...change, audit_id: crypto.randomUUID() })),
    }, z.null(), p);
  };
  remove: SubscriptionStore["remove"] = async (p, id, revision) => {
    await this.call(
      "subscription_remove",
      { id, revision, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
  setStatus: SubscriptionStore["setStatus"] = async (
    p,
    id,
    revision,
    status,
  ) => {
    await this.call(
      "subscription_status",
      { id, revision, status, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
  rotate: SubscriptionStore["rotate"] = async (
    p,
    id,
    revision,
    hash,
    sealed,
    links = [],
  ) => {
    await this.call(
      "subscription_rotate",
      { id, revision, hash, sealed, links, receipt: this.receipt, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
  assertLink: SubscriptionStore["assertLink"] = async (p, id, revision) => {
    await this.call("subscription_assert_link", { id, revision }, z.null(), p);
  };
  readReceipt: SubscriptionStore["readReceipt"] = (p, receipt_id) =>
    this.call(
      "subscription_receipt",
      { receipt_id },
      receiptSchema.nullable(),
      p,
    );
  cleanReceipts: SubscriptionStore["cleanReceipts"] = async () => {
    await this.call(
      "subscription_clean_receipts",
      {
        limit: databaseLimitsSchema.parse(
          JSON.parse(this.env.DATABASE_LIMITS_JSON ?? "{}"),
        ).retention_batch_rows,
      },
      z.null(),
    );
  };
}
