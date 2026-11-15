import { sourceSyncCall } from "./source-sync.ts";
import { sourceImportFormatSchema, z } from "@palsproxy/contracts";
import { PgSourceReader } from "./source-reader.ts";
import type { SourceStore } from "../source-store.ts";
import type { SourceActor } from "../../services/source-actor.ts";
import type { Receipt } from "../../services/idempotency.ts";
import { AppError } from "../../services/errors.ts";
import { databaseLimitsSchema } from "../../database/config.ts";
const integer = z.number().int().safe();
const receiptSchema = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.literal("source"),
  resource_id: z.string(),
  response_json: z.string().nullable(),
  response_sealed: z.string().nullable(),
  created_at: integer,
  expires_at: integer,
  available: integer,
});
const planSchema = z.object({
  target: z.string(),
  keys: z.array(z.string()),
  mappings: z.array(
    z.object({ identity_key: z.string(), group_id: z.string() }),
  ),
  groups: z.array(z.object({ id: z.string(), revision: integer })),
});
const statuses: Record<string, AppError["status"]> = {
  forbidden: 403,
  not_found: 404,
  revision_conflict: 409,
  invalid_input: 400,
  usage_resource_limit: 409,
  usage_content_limit: 409,
  source_kind_mismatch: 400,
  database_feature_unavailable: 503,
};
type Action =
  | "source_update"
  | "source_record"
  | "source_metadata"
  | "source_create"
  | "source_replace"
  | "source_owner_name"
  | "source_plan"
  | "source_receipt"
  | "source_clean_receipts"
  | "source_assert_node";
export class PgSources extends PgSourceReader implements SourceStore {
  // Content mutations read the current encrypted snapshot before replacing it.
  // SQL still requires a live write grant and ownership when read scope is absent.
  protected override allowOwnedWrite = true;
  receipt?: Receipt;
  async perform<T>(
    action: Action,
    p: SourceActor,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    if (
      p.kind === "source_refresh" &&
      action !== "source_plan" &&
      action !== "source_replace"
    )
      return this.unavailable();
    const requestId = p.kind === "source_refresh" ? undefined : p.request_id;
    const payload = { ...input, principal: p };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(
          action,
          payload,
          z.unknown(),
          requestId,
        );
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                action === "source_create" || action === "source_replace"
                  ? "SELECT source_write_v1($1,$2::jsonb,$3) AS result"
                  : action === "source_update" ||
                      action === "source_record" ||
                      action === "source_metadata"
                    ? "SELECT source_edit_v1($1,$2::jsonb,$3) AS result"
                    : "SELECT source_access_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), requestId ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (e) {
      if ((e as { sqlstate?: string }).sqlstate === "23505")
        throw new AppError(
          "revision_conflict",
          409,
          "来源或请求已由另一操作更新。",
        );
      throw e;
    }
    const failed = z.object({ error: z.string() }).safeParse(raw);
    if (failed.success && Object.hasOwn(statuses, failed.data.error))
      throw new AppError(
        failed.data.error,
        statuses[failed.data.error],
        "来源状态、权限或额度已改变。",
      );
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "来源响应无效。");
    return parsed.data.data;
  }
  principal() {
    if (
      this.actor.kind !== "session" &&
      this.actor.kind !== "key" &&
      this.actor.kind !== "source_refresh"
    )
      return this.unavailable();
    return this.actor;
  }
  unavailable(): never {
    throw new AppError(
      "database_feature_unavailable",
      503,
      "此来源操作尚未完成数据库适配。",
    );
  }
  ownerName: SourceStore["ownerName"] = (id) =>
    this.perform("source_owner_name", this.principal(), { id }, z.string());
  plan: SourceStore["plan"] = (p, id, keys) =>
    this.perform("source_plan", p, { id, keys }, planSchema);
  readReceipt: SourceStore["readReceipt"] = (p, id) =>
    this.perform(
      "source_receipt",
      p,
      { receipt_id: id },
      receiptSchema.nullable(),
    );
  cleanReceipts: SourceStore["cleanReceipts"] = async () => {
    const limit = databaseLimitsSchema.parse(
      JSON.parse(this.env.DATABASE_LIMITS_JSON ?? "{}"),
    ).retention_batch_rows;
    await this.perform(
      "source_clean_receipts",
      this.principal(),
      { limit },
      z.null(),
    );
  };
  create: SourceStore["create"] = async (
    p,
    source,
    snapshot,
    sealedUrl,
    plan,
    job,
    distribution,
    sealedHeaders,
  ) => {
    if (source.kind === "managed") this.unavailable();
    await this.perform(
      "source_create",
      p,
      {
        id: source.id,
        source,
        snapshot,
        sealed_url: sealedUrl,
        sealed_headers: sealedHeaders,
        job,
        plan,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
        ...(distribution === undefined ? {} : { distribution }),
      },
      z.null(),
    );
  };
  replace: SourceStore["replace"] = async (
    p,
    id,
    revision,
    snapshot,
    plan,
    remote,
    job,
    edit,
  ) => {
    await this.perform(
      "source_replace",
      p,
      {
        id,
        revision,
        snapshot,
        plan,
        remote,
        job,
        edit,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  assertNodeRead: SourceStore["assertNodeRead"] = async (
    p,
    source,
    writing = false,
  ) => {
    await this.perform(
      "source_assert_node",
      p,
      { ...source, writing },
      z.null(),
    );
  };
  remote: SourceStore["remote"] = (id) =>
    sourceSyncCall(
      this.env,
      "source_remote",
      { id, principal: this.principal() },
      z
        .object({
          sealed_url: z.string(),
          sealed_headers: z.string().nullable(),
          input_format: sourceImportFormatSchema,
        })
        .nullable(),
    );
  update: SourceStore["update"] = async (p, id, revision, edit) => {
    await this.perform(
      "source_update",
      p,
      { id, revision, edit, audit_id: crypto.randomUUID() },
      z.null(),
    );
  };
  record: SourceStore["record"] = async (p, id, revision, record) => {
    await this.perform(
      "source_record",
      p,
      { id, revision, record, audit_id: crypto.randomUUID() },
      z.null(),
    );
  };
  importSettings: SourceStore["importSettings"] = async (
    principal,
    id,
    revision,
    inputFormat,
    headers,
    refreshInterval,
  ) => {
    await sourceSyncCall(
      this.env,
      "source_import_settings",
      {
        principal,
        id,
        revision,
        input_format: inputFormat,
        headers,
        refresh_interval: refreshInterval,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  enqueue: SourceStore["enqueue"] = async (principal, job) => {
    await sourceSyncCall(
      this.env,
      "source_enqueue",
      { principal, job, audit_id: crypto.randomUUID() },
      z.null(),
    );
  };
}
