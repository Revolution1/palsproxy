import { GroupChangeRepository } from "./group-change.ts";
import { z, groupSchema } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
type GroupCatalogStore = GroupMutations &
  Pick<
    CircleRepository,
    "groups" | "createGroup" | "receipt" | "readReceipt" | "cleanReceipts"
  >;
type GroupUpdate = { name: string; status: string; member_ids?: string[] };
interface GroupMutations {
  snapshot(p: Principal, id: string): Promise<string>;
  changeGroup(
    p: Principal,
    id: string,
    revision: number,
    input: GroupUpdate,
    snapshot?: string,
  ): Promise<void>;
  removeGroup(
    p: Principal,
    id: string,
    revision: number,
    snapshot: string,
  ): Promise<void>;
  replaceGroupMembers(
    p: Principal,
    id: string,
    revision: number,
    memberIds: string[],
  ): Promise<void>;
}
type Action =
  | "group_snapshot"
  | "group_update"
  | "group_delete"
  | "group_members"
  | "groups_list"
  | "group_create"
  | "group_receipt"
  | "group_clean_receipts";
const integer = z.number().int().safe();
const receiptSchema = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.literal("group"),
  resource_id: z.string(),
  response_json: z.string().nullable(),
  response_sealed: z.string().nullable(),
  created_at: integer,
  expires_at: integer,
  available: integer,
});
const errors: Record<string, AppError["status"]> = {
  not_found: 404,
  forbidden: 403,
  revision_conflict: 409,
  invalid_input: 400,
  database_feature_unavailable: 503,
};
class PgGroupCatalog implements GroupCatalogStore {
  receipt?: Receipt;
  readonly env: Bindings;
  readonly p: Principal;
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
                [
                  "group_snapshot",
                  "group_update",
                  "group_delete",
                  "group_members",
                ].includes(action)
                  ? "SELECT group_change_v1($1,$2::jsonb,$3) AS result"
                  : "SELECT group_catalog_v1($1,$2::jsonb,$3) AS result",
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

  snapshot(p: Principal, id: string) {
    return this.call(p, "group_snapshot", { id }, z.string());
  }
  async mutate(p: Principal, action: Action, input: Record<string, unknown>) {
    await this.call(
      p,
      action,
      {
        ...input,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
  changeGroup(
    p: Principal,
    id: string,
    revision: number,
    input: GroupUpdate,
    snapshot?: string,
  ) {
    return this.mutate(p, "group_update", { id, revision, input, snapshot });
  }
  removeGroup(p: Principal, id: string, revision: number, snapshot: string) {
    return this.mutate(p, "group_delete", { id, revision, snapshot });
  }
  replaceGroupMembers(
    p: Principal,
    id: string,
    revision: number,
    memberIds: string[],
  ) {
    return this.mutate(p, "group_members", {
      id,
      revision,
      member_ids: memberIds,
    });
  }
  groups(p: Principal, cursor: string) {
    return this.call(
      p,
      "groups_list",
      { cursor },
      z.array(groupSchema).max(51),
    );
  }
  readReceipt(p: Principal, id: string) {
    return this.call(
      p,
      "group_receipt",
      { receipt_id: id },
      receiptSchema.nullable(),
    );
  }
  async cleanReceipts(_now: number) {
    await this.call(this.p, "group_clean_receipts", {}, z.null());
  }
  async createGroup(p: Principal, id: string, name: string) {
    await this.call(
      p,
      "group_create",
      {
        id,
        name,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
}
class D1Groups extends GroupChangeRepository implements GroupMutations {
  private writeScope(p: Principal, id: string) {
    if (p.kind !== "key") return [];
    const guard = crypto.randomUUID();
    return [
      ...this.credentialScopeGuard(p, "groups:manage"),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.groups.existing_ids') g WHERE k.id=? AND g.value=?) THEN 1 ELSE 0 END",
        guard,
        p.key_id!,
        id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  changeGroup(
    p: Principal,
    id: string,
    revision: number,
    input: GroupUpdate,
    snapshot?: string,
  ) {
    return this.updateGroup(p, id, revision, input, [
      ...this.writeScope(p, id),
      ...(snapshot === undefined ? [] : this.unchanged(p, id, snapshot)),
    ]);
  }
  removeGroup(p: Principal, id: string, revision: number, snapshot: string) {
    return this.deleteGroup(p, id, revision, [
      ...this.writeScope(p, id),
      ...this.unchanged(p, id, snapshot),
    ]);
  }
  replaceGroupMembers(
    p: Principal,
    id: string,
    revision: number,
    memberIds: string[],
  ) {
    return this.setGroupMembers(
      p,
      id,
      revision,
      memberIds,
      this.writeScope(p, id),
    );
  }
}
export function groupCatalogStore(
  env: Bindings,
  p: Principal,
): GroupCatalogStore {
  if (env.DATABASE_PROVIDER === "postgres") return new PgGroupCatalog(env, p);
  if (env.DATABASE_PROVIDER && env.DATABASE_PROVIDER !== "d1")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return new D1Groups(env.DB);
}
