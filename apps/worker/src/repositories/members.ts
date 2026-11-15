import {
  z,
  publicMemberSchema,
  managedMemberSchema,
  managedMemberDetailSchema,
  type ManagedMemberListFilters,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { CircleRepository } from "./circle.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";
export type MemberStore = {
  directory(
    p: Principal,
    cursor: string,
    filters?: ManagedMemberListFilters,
    id?: string,
  ): Promise<z.infer<typeof publicMemberSchema>[]>;
} & Pick<
  CircleRepository,
  | "members"
  | "managedMember"
  | "memberAccess"
  | "profile"
  | "avatar"
  | "updateMember"
>;
export const memberActions = [
  "public_members",
  "managed_members",
  "managed_member",
  "member_access",
  "member_update",
  "member_profile",
  "member_avatar",
] as const;
type Action = (typeof memberActions)[number];
const statuses: Record<string, AppError["status"]> = {
  forbidden: 403,
  revision_conflict: 409,
  not_found: 404,
  invalid_input: 400,
  database_feature_unavailable: 503,
};
class PgMembers implements MemberStore {
  readonly env: Bindings;
  readonly p: Principal;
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
    const payload = { ...input, principal: p, now: nowSeconds() };
    let value: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        value = await this.env.PG_IDENTITY_RPC.call(
          action,
          payload,
          z.unknown(),
          p.request_id,
        );
      else if (this.env.PG)
        value = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                action === "public_members"
                  ? "SELECT member_directory_v1($1,$2::jsonb,$3) AS result"
                  : "SELECT member_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), p.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (e) {
      if ((e as { sqlstate?: string }).sqlstate === "23505")
        throw new AppError("revision_conflict", 409, "数据或权限已改变。");
      throw e;
    }
    const failure = z.object({ error: z.string() }).safeParse(value);
    if (failure.success && Object.hasOwn(statuses, failure.data.error))
      throw new AppError(
        failure.data.error,
        statuses[failure.data.error],
        "权限或资源状态已改变。",
      );
    const parsed = z.object({ data: schema }).safeParse(value);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "数据库响应无效。");
    return parsed.data.data;
  }
  directory(
    p: Principal,
    cursor: string,
    filters: ManagedMemberListFilters = {},
    id?: string,
  ) {
    return this.call(
      "public_members",
      p,
      { cursor, ...filters, id },
      z.array(publicMemberSchema).max(51),
    );
  }
  members(
    p: Principal,
    cursor: string,
    managed: boolean,
    filters: ManagedMemberListFilters = {},
    _id?: string,
  ) {
    if (!managed)
      throw new AppError(
        "database_feature_unavailable",
        503,
        "公开成员目录依赖的来源授权尚未迁移。",
      );
    return this.call(
      "managed_members",
      p,
      { cursor, ...filters },
      z.array(managedMemberSchema).max(51),
    );
  }
  managedMember(p: Principal, id: string) {
    return this.call(
      "managed_member",
      p,
      { id },
      managedMemberDetailSchema.nullable(),
    );
  }
  memberAccess(id: string) {
    return this.call(
      "member_access",
      this.p,
      { id },
      z.object({ role: z.string(), status: z.string() }).nullable(),
    );
  }
  async profile(
    p: Principal,
    name: string,
    bio?: string,
    avatar?: { hash: string; png: string } | null,
  ) {
    await this.call(
      "member_profile",
      p,
      {
        name,
        bio,
        avatar,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
  async avatar(p: Principal, id: string, hash: string) {
    return (
      (await this.call(
        "member_avatar",
        p,
        { id, hash },
        z.object({ png: z.string() }).nullable(),
      )) ?? undefined
    );
  }
  async updateMember(
    p: Principal,
    id: string,
    revision: number,
    input: { role: string; status: string },
  ) {
    await this.call(
      "member_update",
      p,
      {
        id,
        revision,
        ...input,
        audit_id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      },
      z.null(),
    );
  }
}
class D1Members extends CircleRepository {
  async directory(
    p: Principal,
    cursor: string,
    filters: ManagedMemberListFilters = {},
    id?: string,
  ) {
    try {
      return z
        .array(publicMemberSchema)
        .parse(await this.members(p, cursor, false, filters, id));
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "成员读取权限已改变。");
      throw error;
    }
  }
}
export function memberStore(env: Bindings, p: Principal): MemberStore {
  const provider = env.DATABASE_PROVIDER ?? "d1";
  if (provider !== "d1" && provider !== "postgres")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return provider === "postgres"
    ? new PgMembers(env, p)
    : new D1Members(env.DB);
}
