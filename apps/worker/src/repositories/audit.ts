import {
  z,
  adminAuditSchema,
  activitySchema,
  type AdminAuditFilters,
  type ActivityFilters,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";
import { AdminAuditRepository } from "./admin-audit.ts";
import { ActivityRepository } from "./activity.ts";
export type AdminAuditStore = Pick<AdminAuditRepository, "list">;
export type ActivityStore = Pick<ActivityRepository, "list">;
export const auditActions = ["audit_admin", "activity_personal"] as const;
type Action = (typeof auditActions)[number];
const activityRow = activitySchema.shape.items.element
  .omit({ target: true })
  .extend({
    target_kind: z.string().nullable(),
    target_id: z.string().nullable(),
    target_name: z.string().nullable(),
    target_parent_id: z.string().nullable(),
    target_version: z.number().nullable(),
  });
async function call<T>(
  env: Bindings,
  p: Principal,
  action: Action,
  cursor: string,
  filters: ActivityFilters,
  schema: z.ZodType<T>,
): Promise<T> {
  const body = {
    principal: p,
    ...(action === "audit_admin" ? { include_egress_change: true } : {}),
    now: nowSeconds(),
    cursor,
    filters: {
      ...filters,
      ...(filters.from ? { from: new Date(filters.from).toISOString() } : {}),
      ...(filters.to ? { to: new Date(filters.to).toISOString() } : {}),
    },
  };
  let raw: unknown;
  if (env.PG_IDENTITY_RPC)
    raw = await env.PG_IDENTITY_RPC.call(
      action,
      body,
      z.unknown(),
      p.request_id,
    );
  else if (env.PG)
    raw = await env.PG.transaction(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT audit_v1($1,$2::jsonb,$3) AS result",
            [action, JSON.stringify(body), p.request_id ?? null],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const failed = z.object({ error: z.literal("forbidden") }).safeParse(raw);
  if (failed.success)
    throw new AppError("forbidden", 403, "没有读取审计的权限。");
  const value = z.object({ data: schema }).safeParse(raw);
  if (!value.success)
    throw new AppError("database_operation_failed", 503, "数据库响应无效。");
  return value.data.data;
}
class PgAdminAudit implements AdminAuditStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  list(p: Principal, cursor: string, filters: AdminAuditFilters) {
    return call(
      this.env,
      p,
      "audit_admin",
      cursor,
      filters,
      z.array(adminAuditSchema.shape.items.element).max(51),
    );
  }
}
class PgActivity implements ActivityStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  list(p: Principal, cursor: string, filters: ActivityFilters) {
    return call(
      this.env,
      p,
      "activity_personal",
      cursor,
      filters,
      z.array(activityRow).max(51),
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
export function adminAuditStore(env: Bindings): AdminAuditStore {
  return pg(env) ? new PgAdminAudit(env) : new AdminAuditRepository(env.DB);
}
export function activityStore(env: Bindings): ActivityStore {
  return pg(env) ? new PgActivity(env) : new ActivityRepository(env.DB);
}
