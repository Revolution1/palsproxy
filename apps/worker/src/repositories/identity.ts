import {
  SupabaseAuthRepository,
  SupabaseInstanceRepository,
} from "./supabase/identity.ts";
import { AuthRepository } from "./auth.ts";
import { InstanceRepository } from "./instance.ts";
import { PostgresAuthRepository } from "./postgres/auth.ts";
import { PostgresInstanceRepository } from "./postgres/instance.ts";
import { AppError } from "../services/errors.ts";
import type { Bindings } from "../types.ts";
export type AuthStore = Pick<
  AuthRepository,
  | "requestId"
  | "policy"
  | "invitationPreview"
  | "owner"
  | "password"
  | "limit"
  | "cleanup"
  | "session"
  | "revoke"
  | "issue"
  | "bootstrap"
  | "setPassword"
  | "putOAuth"
  | "consumeOAuth"
  | "githubMember"
  | "bindGithub"
>;
export type InstanceStore = Pick<InstanceRepository, "read" | "initialize">;
function postgres(env: Bindings) {
  if (!env.PG)
    throw new AppError("storage_unavailable", 503, "PostgreSQL存储尚未配置。");
  return env.PG;
}
function provider(env: Bindings) {
  const value = env.DATABASE_PROVIDER ?? "d1";
  if (value !== "d1" && value !== "postgres")
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库后端无效。",
    );
  return value;
}
export function authStore(env: Bindings, requestId?: string): AuthStore {
  return provider(env) === "postgres"
    ? env.PG_IDENTITY_RPC
      ? new SupabaseAuthRepository(env.PG_IDENTITY_RPC, requestId)
      : new PostgresAuthRepository(postgres(env), requestId)
    : new AuthRepository(env.DB, requestId);
}
export function instanceStore(
  env: Bindings,
  requestId?: string,
): InstanceStore {
  return provider(env) === "postgres"
    ? env.PG_IDENTITY_RPC
      ? new SupabaseInstanceRepository(env.PG_IDENTITY_RPC, requestId)
      : new PostgresInstanceRepository(postgres(env), requestId)
    : new InstanceRepository(env.DB, requestId);
}
