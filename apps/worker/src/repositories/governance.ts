import {
  z,
  siteSchema,
  type KeyInput,
  type siteInputSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { CircleRepository } from "./circle.ts";
import { AccessPolicyRepository } from "./access-policy.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";
export const governanceActions = [
  "key_lookup",
  "key_use",
  "keys_list",
  "key_policy",
  "key_create",
  "key_delete",
  "key_revoke",
  "key_receipt",
  "key_clean_receipts",
  "site_read",
  "site_update",
] as const;
type Action = (typeof governanceActions)[number];
export type CredentialStore = Pick<
  CircleRepository,
  | "keys"
  | "createKey"
  | "deleteKey"
  | "revokeKey"
  | "findKey"
  | "recordKeyUse"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export type SiteStore = Pick<CircleRepository, "managedSite" | "updateSite">;
const integer = z.number().int().safe();
const keyRow = z.object({
  id: z.string(),
  name: z.string(),
  created_at: integer,
  expires_at: integer,
  revoked_at: integer.nullable(),
  last_used_at: integer.nullable(),
});
const foundKey = keyRow
  .pick({ id: true, created_at: true })
  .extend({
    member_id: z.string(),
    role: z.enum(["owner", "admin", "member"]),
  });
const receiptRow = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.literal("api_key"),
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
  reauthentication_required: 401,
  database_feature_unavailable: 503,
};
async function call<T>(
  env: Bindings,
  p: Principal | undefined,
  action: Action,
  input: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  const body = { ...input, principal: p, now: nowSeconds() };
  let raw: unknown;
  try {
    if (env.PG_IDENTITY_RPC)
      raw = await env.PG_IDENTITY_RPC.call(
        action,
        body,
        z.unknown(),
        p?.request_id,
      );
    else if (env.PG)
      raw = await env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT governance_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(body), p?.request_id ?? null],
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
class PgGovernance implements CredentialStore, SiteStore {
  receipt?: Receipt;
  readonly env: Bindings;
  readonly p?: Principal;
  constructor(env: Bindings, p?: Principal) {
    this.env = env;
    this.p = p;
  }
  keys(_memberId: string, cursor: string) {
    return call(
      this.env,
      this.p,
      "keys_list",
      { cursor },
      z.array(keyRow).max(51),
    );
  }
  findKey(hash: string, _now: number) {
    return call(
      this.env,
      undefined,
      "key_lookup",
      { hash },
      foundKey.nullable(),
    );
  }
  async recordKeyUse(hash: string, _now: number) {
    await call(this.env, undefined, "key_use", { hash }, z.null());
  }
  readReceipt(p: Principal, id: string) {
    return call(
      this.env,
      p,
      "key_receipt",
      { receipt_id: id },
      receiptRow.nullable(),
    );
  }
  async cleanReceipts(_now: number) {
    await call(this.env, this.p, "key_clean_receipts", {}, z.null());
  }
  async createKey(
    p: Principal,
    id: string,
    hash: string,
    input: KeyInput,
    now: number,
  ) {
    await call(
      this.env,
      p,
      "key_create",
      {
        id,
        hash,
        input,
        created_epoch: now,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
  async deleteKey(p: Principal, id: string) {
    await call(this.env, p, "key_delete", {
      id,
      audit_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    }, z.null());
  }
  async revokeKey(p: Principal, id: string) {
    await call(
      this.env,
      p,
      "key_revoke",
      {
        id,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
  async managedSite(p: Principal) {
    return (
      (await call(this.env, p, "site_read", {}, siteSchema.nullable())) ??
      undefined
    );
  }
  async updateSite(
    p: Principal,
    revision: number,
    input: z.infer<typeof siteInputSchema>,
  ) {
    await call(
      this.env,
      p,
      "site_update",
      {
        revision,
        input,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
}
class D1Credentials extends CircleRepository {
  readonly principal?: Principal;
  constructor(env: Bindings, p?: Principal) {
    super(env.DB);
    this.principal = p;
  }
  async keys(memberId: string, cursor: string) {
    if (!this.principal)
      throw new AppError("forbidden", 403, "此操作需要浏览器会话。");
    const results = await this.db
      .batch([
        ...this.principalGuard(this.principal),
        this.statement(
          "SELECT id,name,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE member_id=? AND deleted_at IS NULL AND id>? ORDER BY id LIMIT 51",
          memberId,
          cursor,
        ),
      ])
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "权限已改变。");
        throw error;
      });
    return results.at(-1)!.results as z.infer<typeof keyRow>[];
  }
  async readReceipt(p: Principal, id: string) {
    if (p.kind !== "session")
      throw new AppError("forbidden", 403, "此操作需要浏览器会话。");
    const guard = crypto.randomUUID(),
      now = nowSeconds();
    const result = await this.db
      .batch([
        ...this.principalGuard(p),
        this.statement(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND member_id=? AND created_at>=?) THEN 1 ELSE 0 END",
          guard,
          p.hash,
          p.id,
          now - 600,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          "SELECT r.*,CASE WHEN k.revoked_at IS NULL AND k.expires_at>? THEN 1 ELSE 0 END AS available FROM operation_receipts r JOIN api_keys k ON k.id=r.resource_id WHERE r.id=? AND r.resource_kind='api_key' AND k.member_id=?",
          now,
          id,
          p.id,
        ),
      ])
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("reauthentication_required", 401, "请重新登录。");
        throw error;
      });
    return (
      (result.at(-1)!.results[0] as
        (Receipt & { available: number }) | undefined) ?? null
    );
  }
  async cleanReceipts(now: number) {
    const p = this.principal;
    if (!p) throw new AppError("forbidden", 403, "此操作需要浏览器会话。");
    await this.db
      .batch([
        ...this.principalGuard(p),
        this.statement(
          "UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT r.id FROM operation_receipts r JOIN api_keys k ON k.id=r.resource_id WHERE r.resource_kind='api_key' AND k.member_id=? AND r.expires_at<=? AND (r.response_sealed IS NOT NULL OR r.response_json IS NOT NULL) ORDER BY r.expires_at LIMIT 64)",
          p.id,
          now,
        ),
        this.statement(
          "DELETE FROM operation_receipts WHERE id IN(SELECT r.id FROM operation_receipts r JOIN api_keys k ON k.id=r.resource_id WHERE r.resource_kind='api_key' AND k.member_id=? AND r.created_at<? ORDER BY r.created_at LIMIT 64)",
          p.id,
          now - 604800,
        ),
      ])
      .catch((error) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "权限已改变。");
        throw error;
      });
  }
}
function pg(env: Bindings) {
  const value = env.DATABASE_PROVIDER ?? "d1";
  if (value !== "d1" && value !== "postgres")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return value === "postgres";
}
export function credentialStore(env: Bindings, p?: Principal): CredentialStore {
  return pg(env) ? new PgGovernance(env, p) : new D1Credentials(env, p);
}
export function siteStore(env: Bindings): SiteStore {
  return pg(env) ? new PgGovernance(env) : new CircleRepository(env.DB);
}
export async function credentialPolicy(env: Bindings, p: Principal) {
  return pg(env)
    ? call(env, p, "key_policy", {}, z.object({ key_days: integer }))
    : new AccessPolicyRepository(env.DB).read();
}
