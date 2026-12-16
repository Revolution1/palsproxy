import { z, type AccessPolicyInput } from "@palsproxy/contracts";
import { SessionRepository } from "./sessions.ts";
import { AccessPolicyRepository } from "./access-policy.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";
export type SessionStore = Pick<SessionRepository, "list" | "revokeOthers">;
export type AccessStore = Pick<AccessPolicyRepository, "read" | "update">;
const integer = z.number().int().safe();
const access = z.object({
  id: integer,
  revision: integer,
  member_count: integer,
  invitations_enabled: integer,
  invitation_days: integer,
  member_limit: integer,
  session_days: integer,
  key_days: integer,
  member_invitations: integer,
  password_allowed: integer,
  github_allowed: integer,
});
const sessions = z.object({
  totals: z.object({ total: integer, others: integer }),
  observed_at: integer,
  rows: z
    .array(
      z.object({
        id: z.string().regex(/^[a-f0-9]{32}$/),
        method: z.enum(["password", "github"]),
        created_at: integer,
        expires_at: integer,
        current: integer,
        device: z.string().nullable(),
        last_active_at: integer.nullable(),
      }),
    )
    .max(51),
});
const errors: Record<string, AppError["status"]> = {
  forbidden: 403,
  authentication_required: 401,
  reauthentication_required: 401,
  revision_conflict: 409,
  invalid_input: 400,
  database_feature_unavailable: 503,
};
async function call<T>(
  env: Bindings,
  action:
    | "sessions_list"
    | "sessions_revoke_others"
    | "access_read"
    | "access_update",
  p: Principal,
  input: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  const payload = { ...input, principal: p, now: nowSeconds() };
  let raw: unknown;
  if (env.PG_IDENTITY_RPC)
    raw = await env.PG_IDENTITY_RPC.call(
      action,
      payload,
      z.unknown(),
      p.request_id,
    );
  else if (env.PG)
    raw = await env.PG.transaction(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT security_v1($1,$2::jsonb,$3) AS result",
            [action, JSON.stringify(payload), p.request_id ?? null],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const failure = z.object({ error: z.string() }).safeParse(raw);
  if (failure.success && Object.hasOwn(errors, failure.data.error))
    throw new AppError(
      failure.data.error,
      errors[failure.data.error],
      "权限或资源状态已改变。",
    );
  const result = z.object({ data: schema }).safeParse(raw);
  if (!result.success)
    throw new AppError(
      "database_operation_failed",
      503,
      "数据库响应无效。",
      true,
    );
  return result.data.data;
}
class PgSessions implements SessionStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  list(p: Principal, cursor?: { time: number; id: string }) {
    return call(
      this.env,
      "sessions_list",
      p,
      { cursor_time: cursor?.time, cursor_id: cursor?.id },
      sessions,
    );
  }
  revokeOthers(p: Principal, id: string) {
    return call(
      this.env,
      "sessions_revoke_others",
      p,
      { id },
      z.object({ revoked_count: integer }),
    );
  }
}
class PgAccess implements AccessStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  read(p?: Principal) {
    if (!p) throw new AppError("forbidden", 403, "此读取需要管理身份。");
    return call(this.env, "access_read", p, {}, access.nullable());
  }
  async update(
    p: Principal,
    revision: number,
    input: AccessPolicyInput,
    githubReady: boolean,
    environmentRevision: number,
  ) {
    await call(
      this.env,
      "access_update",
      p,
      {
        revision,
        input,
        github_ready: githubReady,
        environment_revision: environmentRevision,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  }
}
function isPostgres(env: Bindings) {
  const provider = env.DATABASE_PROVIDER ?? "d1";
  if (provider !== "d1" && provider !== "postgres")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return provider === "postgres";
}
export function sessionStore(env: Bindings): SessionStore {
  return isPostgres(env) ? new PgSessions(env) : new SessionRepository(env.DB);
}
export function accessStore(env: Bindings): AccessStore {
  return isPostgres(env)
    ? new PgAccess(env)
    : new AccessPolicyRepository(env.DB);
}
