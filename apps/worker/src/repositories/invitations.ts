import type { InvitationFilters } from "@palsproxy/contracts";
import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { CircleRepository } from "./circle.ts";
import { AccessPolicyRepository } from "./access-policy.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";
export type InvitationStore = Pick<
  CircleRepository,
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
  | "invitations"
  | "addInvitation"
  | "invitationReceipt"
  | "revokeInvitation"
>;
const integer = z.number().int().safe();
const invitation = z.object({
  id: z.string(),
  email: z.string().nullable(),
  created_by: z.string(),
  creator_name: z.string(),
  created_at: integer,
  expires_at: integer,
  consumed_at: integer.nullable(),
  revoked_at: integer.nullable(),
});
const receipt = z.object({
  id: z.string(),
  request_hash: z.string(),
  resource_kind: z.literal("invitation"),
  resource_id: z.string(),
  response_json: z.string().nullable(),
  response_sealed: z.string().nullable(),
  created_at: integer,
  expires_at: integer,
  available: integer,
});
const policy = z.object({
  id: integer,
  revision: integer,
  invitations_enabled: integer,
  invitation_days: integer,
  member_invitations: integer,
  key_days: integer,
});
const statuses: Record<string, AppError["status"]> = {
  forbidden: 403,
  revision_conflict: 409,
  invalid_input: 400,
  usage_budget_exceeded: 429,
  database_feature_unavailable: 503,
};
async function call<T>(
  env: Bindings,
  p: Principal,
  action: InvitationAction,
  input: Record<string, unknown>,
  schema: z.ZodType<T>,
) {
  const body = { ...input, principal: p, now: nowSeconds() };
  let result: unknown;
  if (env.PG_IDENTITY_RPC)
    result = await env.PG_IDENTITY_RPC.call(
      action,
      body,
      z.unknown(),
      p.request_id,
    );
  else if (env.PG)
    result = await env.PG.transaction(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT invitation_v1($1,$2::jsonb,$3) AS result",
            [action, JSON.stringify(body), p.request_id ?? null],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const failed = z.object({ error: z.string() }).safeParse(result);
  if (failed.success && Object.hasOwn(statuses, failed.data.error))
    throw new AppError(
      failed.data.error,
      statuses[failed.data.error],
      "权限或资源状态已改变。",
    );
  const parsed = z.object({ data: schema }).safeParse(result);
  if (!parsed.success)
    throw new AppError("database_operation_failed", 503, "数据库响应无效。");
  return parsed.data.data;
}
export const invitationActions = [
  "requests_admit",
  "invitation_policy",
  "invitations_list",
  "invitation_create",
  "invitation_revoke",
  "invitation_receipt",
  "invitation_clean_receipts",
] as const;
type InvitationAction = (typeof invitationActions)[number];
class PgInvitations implements InvitationStore {
  receipt?: Receipt;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  readReceipt(p: Principal, id: string) {
    return call(
      this.env,
      p,
      "invitation_receipt",
      { receipt_id: id },
      receipt.nullable(),
    );
  }
  invitationReceipt(p: Principal, id: string) {
    return call(
      this.env,
      p,
      "invitation_receipt",
      { invitation_id: id },
      receipt.nullable(),
    );
  }
  async cleanReceipts(_now: number) {
    await call(this.env, this.p, "invitation_clean_receipts", {}, z.null());
  }
  invitations(p: Principal, cursor: string, filters: InvitationFilters = {}) {
    return call(
      this.env,
      p,
      "invitations_list",
      { cursor, filters },
      z.array(invitation).max(51),
    );
  }
  async addInvitation(
    p: Principal,
    id: string,
    hash: string,
    email: string | null,
    _now: number,
    expiresAt: number,
    policyRevision: number,
  ) {
    try {
      await call(
        this.env,
        p,
        "invitation_create",
        {
          id,
          hash,
          email,
          expires_at: expiresAt,
          policy_revision: policyRevision,
          receipt: this.receipt,
          audit_id: crypto.randomUUID(),
        },
        z.null(),
      );
    } catch (e) {
      if ((e as { sqlstate?: string }).sqlstate === "23505")
        throw new AppError("revision_conflict", 409, "请求已由另一操作完成。");
      throw e;
    }
  }
  async revokeInvitation(p: Principal, id: string) {
    await call(
      this.env,
      p,
      "invitation_revoke",
      { id, audit_id: crypto.randomUUID() },
      z.null(),
    );
  }
}
function pg(env: Bindings) {
  const provider = env.DATABASE_PROVIDER ?? "d1";
  if (provider !== "d1" && provider !== "postgres")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return provider === "postgres";
}
export function invitationStore(env: Bindings, p: Principal): InvitationStore {
  return pg(env) ? new PgInvitations(env, p) : new CircleRepository(env.DB);
}
export function invitationPolicy(env: Bindings, p: Principal) {
  return pg(env)
    ? call(env, p, "invitation_policy", {}, policy)
    : new AccessPolicyRepository(env.DB).read();
}
export function admitBusinessRequest(env: Bindings, p: Principal) {
  return call(env, p, "requests_admit", {}, integer);
}
