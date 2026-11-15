import {
  storageRetentionInputSchema,
  storageRetentionSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { StorageRetentionRepository } from "../storage-retention.ts";
import { requireManager, type Principal } from "../../services/principal.ts";
import { databaseLimitsSchema } from "../../database/config.ts";
import { AppError } from "../../services/errors.ts";
export class PgStorageRetention {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action:
      | "storage_retention_read"
      | "storage_retention_update"
      | "storage_retention_run",
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    principal?: Principal,
  ): Promise<T> {
    const payload = { ...input, principal, audit_id: crypto.randomUUID() };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        principal?.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT storage_retention_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), principal?.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({ error: z.enum(["forbidden", "revision_conflict"]) })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "forbidden" ? 403 : 409,
        "存储策略或权限已改变。",
      );
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "存储策略响应无效。",
      );
    return parsed.data.data;
  }
  read: StorageRetentionRepository["read"] = (
    p,
    now = Date.now(),
    maximumBudget = 10000000000,
  ) => {
    requireManager(p);
    return this.call(
      "storage_retention_read",
      { now, maximum_budget: maximumBudget },
      storageRetentionSchema,
      p,
    );
  };
  update: StorageRetentionRepository["update"] = (p, revision, input) => {
    requireManager(p);
    const policy = storageRetentionInputSchema.parse(input);
    return this.call(
      "storage_retention_update",
      { revision, policy },
      z.object({ ok: z.literal(true) }),
      p,
    );
  };
  run: StorageRetentionRepository["run"] = (
    now = Date.now(),
    maximumBudget = 500000000,
    limits = databaseLimitsSchema.parse({}),
  ) =>
    this.call(
      "storage_retention_run",
      {
        now,
        maximum_budget: maximumBudget,
        limits: databaseLimitsSchema.parse(limits),
      },
      z.object({
        compacted: z.number().int().nonnegative(),
        status: z.string(),
        before_bytes: z.number().nonnegative(),
        after_bytes: z.number().nonnegative(),
      }),
    );
}
