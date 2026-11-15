import { z, recipeVersionSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { Receipt } from "../../services/idempotency.ts";
import type { RecipeStore, RecipeCatalogStore } from "../recipe-store.ts";
import { databaseLimitsSchema } from "../../database/config.ts";
import { AppError } from "../../services/errors.ts";
const int = z.number().int().safe(),
  head = z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(["template", "script"]),
    revision: int,
    last_version: int,
  });
const version = head.extend({
  version: int,
  latest_version: int,
  previous_version: int.nullable(),
  next_version: int.nullable(),
  content_ciphertext: z.string(),
  created_at: z.string(),
});
export const recipeReceiptSchema = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.literal("recipe"),
  resource_id: z.string(),
  response_json: z.string().nullable(),
  response_sealed: z.string().nullable(),
  created_at: int,
  expires_at: int,
  available: int,
});
type Action =
  | "recipe_deletion"
  | "recipe_delete"
  | "recipe_delete_version"
  | "recipe_delete_receipt"
  | "recipe_share_policy"
  | "recipe_share_set"
  | "recipe_share_read"
  | "recipe_shares"
  | "recipe_create"
  | "recipe_append"
  | "recipe_head"
  | "recipe_version"
  | "recipe_list"
  | "recipe_versions"
  | "recipe_dependencies"
  | "recipe_receipt"
  | "recipe_clean_receipts";
export class PgRecipes implements RecipeStore {
  readonly env: Bindings;
  readonly p: Principal;
  receipt?: Receipt;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async call<T>(
    action: Action,
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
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
                action.startsWith("recipe_delet")
                  ? "SELECT recipe_lifecycle_v1($1,$2::jsonb,$3) AS result"
                  : action.startsWith("recipe_share")
                    ? "SELECT recipe_sharing_v1($1,$2::jsonb,$3) AS result"
                    : "SELECT recipe_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), p.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (e) {
      if ((e as { sqlstate?: string }).sqlstate === "23505")
        throw new AppError("revision_conflict", 409, "资产版本或请求已改变。");
      throw e;
    }
    const failed = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
          "database_feature_unavailable",
          "usage_content_limit",
        ]),
      })
      .safeParse(raw);
    if (failed.success) {
      const code = failed.data.error;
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
        "资产或授权已改变。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "资产响应无效。");
    return parsed.data.data;
  }
  create: RecipeStore["create"] = async (
    p,
    input,
    created_at = new Date().toISOString(),
    check,
  ) => {
    await this.call(
      "recipe_create",
      p,
      {
        ...input,
        copy_check: check,
        created_at,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  append: RecipeStore["append"] = async (
    p,
    id,
    revision,
    ciphertext,
    created_at = new Date().toISOString(),
  ) => {
    await this.call(
      "recipe_append",
      p,
      {
        id,
        revision,
        ciphertext,
        created_at,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  head: RecipeStore["head"] = (p, id) =>
    this.call("recipe_head", p, { id }, head);
  version: RecipeStore["version"] = (
    p,
    id,
    versionNumber,
    scope = "recipes:read",
  ) =>
    this.call(
      "recipe_version",
      p,
      { id, version: versionNumber, scope },
      version,
    );
  list: RecipeStore["list"] = (p, cursor, kind) =>
    this.call(
      "recipe_list",
      p,
      { cursor, kind },
      z.array(
        recipeVersionSchema.extend({ subscription_count: int.nullable() }),
      ),
    );
  versions: RecipeCatalogStore["versions"] = (p, id, cursor) =>
    this.call(
      "recipe_versions",
      p,
      { id, cursor },
      z.object({
        rows: z.array(
          recipeVersionSchema.extend({ subscription_count: int.nullable() }),
        ),
        latest: int,
      }),
    );
  dependencies: RecipeCatalogStore["dependencies"] = (p, id, cursor, version) =>
    this.call(
      "recipe_dependencies",
      p,
      { id, cursor, version },
      z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          status: z.string(),
          template_version: int.nullable(),
          script_version: int.nullable(),
        }),
      ),
    );
  readReceipt: RecipeStore["readReceipt"] = (p, receipt_id) =>
    this.call(
      "recipe_receipt",
      p,
      { receipt_id },
      recipeReceiptSchema.nullable(),
    );
  cleanReceipts: RecipeStore["cleanReceipts"] = async () => {
    await this.call(
      "recipe_clean_receipts",
      this.p,
      {
        limit: databaseLimitsSchema.parse(
          JSON.parse(this.env.DATABASE_LIMITS_JSON ?? "{}"),
        ).retention_batch_rows,
      },
      z.null(),
    );
  };
}
