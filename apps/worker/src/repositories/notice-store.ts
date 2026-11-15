import {
  z,
  noticeSchema,
  publishedNoticeSchema,
  type NoticeInput,
} from "@palsproxy/contracts";
import { NoticesRepository } from "./notices.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
export type NoticeStore = Pick<
  NoticesRepository,
  | "list"
  | "create"
  | "edit"
  | "transition"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export const noticeActions = [
  "notices_list",
  "notice_create",
  "notice_edit",
  "notice_transition",
  "notice_receipt",
  "notice_clean_receipts",
] as const;
type Action = (typeof noticeActions)[number];
const integer = z.number().int().safe();
const receiptSchema = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.literal("notice"),
  resource_id: z.string(),
  response_json: z.string().nullable(),
  response_sealed: z.string().nullable(),
  created_at: integer,
  expires_at: integer,
  available: integer,
});
const errors: Record<string, AppError["status"]> = {
  forbidden: 403,
  revision_conflict: 409,
  invalid_input: 400,
  database_feature_unavailable: 503,
};
class PgNotices implements NoticeStore {
  readonly env: Bindings;
  readonly p: Principal;
  receipt?: Receipt;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async call<T>(
    p: Principal,
    action: Action,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const body = { ...input, principal: p, now: nowSeconds() };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(
          action,
          body,
          z.unknown(),
          p.request_id,
        );
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT notice_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(body), p.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (e) {
      if ((e as { sqlstate?: string }).sqlstate === "23505")
        throw new AppError("revision_conflict", 409, "请求已由另一操作完成。");
      throw e;
    }
    const failed = z.object({ error: z.string() }).safeParse(raw);
    if (failed.success && Object.hasOwn(errors, failed.data.error))
      throw new AppError(
        failed.data.error,
        errors[failed.data.error],
        "权限或资源状态已改变。",
      );
    const value = z.object({ data: schema }).safeParse(raw);
    if (!value.success)
      throw new AppError("database_operation_failed", 503, "数据库响应无效。");
    return value.data.data;
  }
  list(p: Principal, cursor: string, managed: boolean) {
    return this.call(
      p,
      "notices_list",
      { cursor, managed },
      z.array(z.union([noticeSchema, publishedNoticeSchema])).max(51),
    );
  }
  readReceipt(p: Principal, id: string) {
    return this.call(
      p,
      "notice_receipt",
      { receipt_id: id },
      receiptSchema.nullable(),
    );
  }
  async cleanReceipts(_now: number) {
    await this.call(this.p, "notice_clean_receipts", {}, z.null());
  }
  async create(p: Principal, id: string, input: NoticeInput, _now: number) {
    await this.call(
      p,
      "notice_create",
      {
        id,
        input,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
  async edit(
    p: Principal,
    id: string,
    revision: number,
    input: NoticeInput,
    _now: number,
  ) {
    await this.call(
      p,
      "notice_edit",
      {
        id,
        revision,
        input,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
  async transition(
    p: Principal,
    id: string,
    revision: number,
    publish: boolean,
    _now: number,
  ) {
    await this.call(
      p,
      "notice_transition",
      {
        id,
        revision,
        publish,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
}
class D1Notices extends NoticesRepository {
  readonly principal: Principal;
  constructor(env: Bindings, p: Principal) {
    super(env.DB);
    this.principal = p;
  }
  async cleanReceipts(now: number) {
    const p = this.principal;
    await this.db
      .batch([
        ...this.principalGuard(p),
        ...this.credentialScopeGuard(p, "site:manage"),
        this.statement(
          "UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT r.id FROM operation_receipts r JOIN notices n ON n.id=r.resource_id WHERE r.resource_kind='notice' AND n.created_by=? AND r.expires_at<=? AND (r.response_sealed IS NOT NULL OR r.response_json IS NOT NULL) ORDER BY r.expires_at LIMIT 64)",
          p.id,
          now,
        ),
        this.statement(
          "DELETE FROM operation_receipts WHERE id IN(SELECT r.id FROM operation_receipts r JOIN notices n ON n.id=r.resource_id WHERE r.resource_kind='notice' AND n.created_by=? AND r.created_at<? ORDER BY r.created_at LIMIT 64)",
          p.id,
          now - 604800,
        ),
      ])
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "公告权限已改变。");
        throw error;
      });
  }
}
export function noticeStore(env: Bindings, p: Principal): NoticeStore {
  const provider = env.DATABASE_PROVIDER ?? "d1";
  if (provider !== "d1" && provider !== "postgres")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return provider === "postgres"
    ? new PgNotices(env, p)
    : new D1Notices(env, p);
}
