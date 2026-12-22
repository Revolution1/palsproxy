import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { SourceSyncRepository } from "../source-sync.ts";
import { AppError } from "../../services/errors.ts";
export type SourceSyncStore = Pick<
  SourceSyncRepository,
  "claim" | "authorize" | "validateJob" | "failJob" | "pending"
>;
const integer = z.number().int().safe();
const jobSchema = z.object({
  id: z.string(),
  source_id: z.string(),
  expected_revision: integer,
  refresh_generation: integer.nullable(),
  authorization_sealed: z.string().nullable(),
  replacement_sealed: z.string().nullable(),
  replacement_headers_sealed: z.string().nullable(),
  state: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
  created_at: integer,
  started_at: integer.nullable(),
  finished_at: integer.nullable(),
  error_code: z.string().nullable(),
  lease_token: z.string().nullable(),
  lease_until: integer.nullable(),
  attempts: integer,
});
export async function sourceSyncCall<T>(
  env: Bindings,
  action:
    | "source_history"
    | "source_import_settings"
    | "source_remote"
    | "source_enqueue"
    | "source_sync_claim"
    | "source_sync_authorize"
    | "source_sync_validate"
    | "source_sync_fail"
    | "source_sync_pending",
  input: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  let raw: unknown;
  if (env.PG_IDENTITY_RPC)
    raw = await env.PG_IDENTITY_RPC.call(action, input, z.unknown());
  else if (env.PG)
    raw = await env.PG.transaction(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT source_sync_v1($1,$2::jsonb) AS result",
            [action, JSON.stringify(input)],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const failure = z
    .object({
      error: z.enum([
        "forbidden",
        "revision_conflict",
        "invalid_input",
        "database_feature_unavailable",
        "usage_content_limit",
      ]),
    })
    .safeParse(raw);
  if (failure.success) {
    const code = failure.data.error;
    throw new AppError(
      code,
      code === "forbidden"
        ? 403
        : code === "revision_conflict" || code === "usage_content_limit"
          ? 409
          : code === "invalid_input"
            ? 400
            : 503,
      "来源或同步授权已改变。",
    );
  }
  const result = z.object({ data: schema }).safeParse(raw);
  if (!result.success)
    throw new AppError("database_operation_failed", 503, "来源同步响应无效。");
  return result.data.data;
}
export class PgSourceSync implements SourceSyncStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  claim: SourceSyncStore["claim"] = (id, requestedByOwner = false) =>
    sourceSyncCall(this.env, "source_sync_claim", { id, requested_by_owner: requestedByOwner }, jobSchema.nullable());
  authorize: SourceSyncStore["authorize"] = async (principal, job) => {
    await sourceSyncCall(
      this.env,
      "source_sync_authorize",
      { principal, job },
      z.null(),
    );
  };
  validateJob: SourceSyncStore["validateJob"] = async (job) => {
    await sourceSyncCall(this.env, "source_sync_validate", { job }, z.null());
  };
  failJob: SourceSyncStore["failJob"] = async (job, code, cancelled, retryUntil) => {
    await sourceSyncCall(
      this.env,
      "source_sync_fail",
      { job, code, cancelled, retryUntil },
      z.null(),
    );
  };
  pending: SourceSyncStore["pending"] = (limit = 10) =>
    sourceSyncCall(
      this.env,
      "source_sync_pending",
      { limit },
      z.array(z.object({ id: z.string() })),
    );
}
