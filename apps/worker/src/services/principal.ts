import { credentialStore } from "../repositories/governance.ts";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../types.ts";
import { appOrigin } from "../auth/config.ts";
import { AuthService, nowSeconds } from "./auth.ts";
import { digest } from "./setup.ts";
import { AppError } from "./errors.ts";
import {
  keyPolicySchema,
  keyScopeSchema,
  z,
  type KeyScope,
  type KeyPolicy,
} from "@palsproxy/contracts";
export type Principal = {
  request_id?: string;
  id: string;
  role: "owner" | "admin" | "member";
  hash: string;
  kind: "session" | "key";
  created_at: number;
  key_id?: string;
  scopes?: KeyScope[];
  policy?: KeyPolicy;
};
// Download credentials cannot be passed to mutation services as a Principal.
export type SubscriptionPrincipal = {
  kind: "subscription";
  id: string;
  role: Principal["role"];
  hash: string;
  subscription_id: string;
  subscription_revision: number;
  subscription_link_id?: string;
};
export type GenerationPrincipal = {
 kind: "subscription_generation";
 id: string;
 role: Principal["role"];
 subscription_id: string;
 subscription_revision: number;
 lease_token: string;
};
export type DeliveryPrincipal = Principal | SubscriptionPrincipal;
export type ReadPrincipal = DeliveryPrincipal | GenerationPrincipal;
export async function principal(
  c: Context<AppEnv>,
  scope?: KeyScope,
): Promise<Principal> {
  const origin = appOrigin(c.env, c.req.url);
  const auth = await AuthService.create(c.env);
  const authorization = c.req.header("Authorization");
  if (authorization !== undefined) {
    if (!/^Bearer pp_[a-f0-9]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "请登录。");
    if (c.req.header("Origin") && c.req.header("Origin") !== origin)
      throw new AppError("origin_not_allowed", 403, "请求来源不匹配。");
    if (!scope) throw new AppError("forbidden", 403, "此操作需要浏览器会话。");
    const hash = await digest(authorization.slice(7));
    const row = await credentialStore(c.env).findKey(
      hash,
      nowSeconds(),
    );
    if (!row) throw new AppError("authentication_required", 401, "密钥无效。");
    const scopes = z.array(keyScopeSchema).parse(JSON.parse(row.scopes));
    if (!scopes.includes(scope) && !(scope.startsWith("invitations:") && scopes.includes("invitations:manage")))
      throw new AppError("forbidden", 403, "密钥没有所需权限。");
    const policy = keyPolicySchema.parse(JSON.parse(row.resource_policy));
    await credentialStore(c.env).recordKeyUse(hash, nowSeconds());
    return {
      id: row.member_id,
      role: row.role,
      kind: "key",
      hash,
      key_id: row.id,
      created_at: row.created_at,
      scopes,
      policy,
    };
  }
  if (c.req.method !== "GET" && c.req.header("Origin") !== origin)
    throw new AppError("origin_not_allowed", 403, "请求来源不匹配。");
  const raw = getCookie(
    c,
    (origin.startsWith("https:") ? "__Host-" : "") + "palsproxy_session",
  );
  const s = await auth.requireSession(raw);
  return {
    id: s.id,
    role: s.role,
    kind: "session",
    hash: await digest(raw!),
    created_at: s.created_at,
  };
}
export function requireManager(p: Principal) {
  if (p.role === "member")
    throw new AppError("forbidden", 403, "没有管理权限。");
}
export function requireFresh(p: Principal) {
  if (p.kind !== "session" || nowSeconds() - p.created_at > 600)
    throw new AppError("reauthentication_required", 401, "请重新登录。");
}
export function resource(
  p: Principal,
  kind: "members" | "groups" | "sources" | "subscriptions",
  id: string,
) {
  if (p.kind === "key" && !p.policy![kind].existing_ids.includes(id))
    throw new AppError("forbidden", 403, "密钥没有此资源权限。");
}
