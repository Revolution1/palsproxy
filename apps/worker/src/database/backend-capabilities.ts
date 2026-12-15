import { backendBusinessAllows } from "./backend-business-operations.ts";
import { openapi } from "../openapi.ts";
import { implementedOperations } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";
/** Explicit migration coverage. Never advertise unported PG business operations. */
const identityOperations = new Set([
  "GET /api/v1/members",
  "GET /api/v1/members/{id}",
  "GET /api/v1/groups",
  "POST /api/v1/groups",
  "POST /api/v1/groups/{id}/preview",
  "PATCH /api/v1/groups/{id}",
  "DELETE /api/v1/groups/{id}",
  "PUT /api/v1/groups/{id}/members",
  "GET /api/health",
  "GET /api/v1/notices",
  "GET /api/v1/admin/notices",
  "POST /api/v1/admin/notices",
  "PATCH /api/v1/admin/notices/{id}",
  "POST /api/v1/admin/notices/{id}/publish",
  "POST /api/v1/admin/notices/{id}/withdraw",
  "GET /api/v1/admin/audit",
  "GET /api/v1/activity",
  "GET /api/v1/admin/site",
  "PATCH /api/v1/admin/site",
  "GET /api/v1/api-keys",
  "POST /api/v1/api-keys",
  "DELETE /api/v1/api-keys/{id}",
  "POST /api/v1/api-keys/{id}/revoke",
  "GET /api/v1/capabilities",
  "GET /api/v1/openapi.json",
  "GET /api/v1/system/status",
  "POST /api/v1/setup",
  "GET /api/v1/auth/bootstrap",
  "GET /api/v1/auth/methods",
  "GET /api/v1/auth/session",
  "GET /api/v1/admin/members",
  "GET /api/v1/admin/members/{id}",
  "PATCH /api/v1/admin/members/{id}",
  "PATCH /api/v1/me",
  "GET /api/v1/members/{id}/avatar/{hash}",
  "GET /api/v1/invitations",
  "POST /api/v1/invitations",
  "GET /api/v1/me/access",
  "GET /api/v1/auth/sessions",
  "POST /api/v1/auth/sessions/revoke-others",
  "GET /api/v1/admin/access",
  "PATCH /api/v1/admin/access",
  "POST /api/v1/auth/invitations/inspect",
  "POST /api/v1/auth/password/login",
  "POST /api/v1/auth/password/bootstrap",
  "POST /api/v1/auth/password",
  "POST /api/v1/auth/logout",
  "POST /api/v1/auth/github/start",
  "GET /api/v1/auth/github/callback",
]);
export function backendAllows(env: Bindings, method: string, path: string) {
  return (
    env.DATABASE_PROVIDER !== "postgres" ||
    identityOperations.has(method + " " + path) ||
    backendBusinessAllows(method, path) ||
    (env.DATABASE_PROVIDER === "postgres" &&
      method === "GET" &&
      /^\/api\/v1\/members\/[a-f0-9-]{36}$/.test(path)) ||
    (env.DATABASE_PROVIDER === "postgres" &&
      ((["PATCH", "DELETE"].includes(method) &&
        /^\/api\/v1\/groups\/[a-f0-9-]{36}$/.test(path)) ||
        (method === "POST" &&
          /^\/api\/v1\/groups\/[a-f0-9-]{36}\/preview$/.test(path)) ||
        (method === "PUT" &&
          /^\/api\/v1\/groups\/[a-f0-9-]{36}\/members$/.test(path)) ||
        (method === "POST" &&
          /^\/api\/v1\/admin\/notices\/[a-f0-9-]{36}\/(publish|withdraw)$/.test(
            path,
          )) ||
        (method === "PATCH" &&
          /^\/api\/v1\/admin\/notices\/[a-f0-9-]{36}$/.test(path)) ||
        (method === "POST" &&
          /^\/api\/v1\/api-keys\/[a-f0-9-]{36}\/revoke$/.test(path)) ||
        (method === "DELETE" &&
          /^\/api\/v1\/api-keys\/[a-f0-9-]{36}$/.test(path)) ||
        (["GET", "PATCH"].includes(method) &&
          /^\/api\/v1\/admin\/members\/[a-f0-9-]{36}$/.test(path)) ||
        (method === "GET" &&
          /^\/api\/v1\/members\/[a-f0-9-]{36}\/avatar\/[a-f0-9]{64}$/.test(
            path,
          )))) ||
    (env.DATABASE_PROVIDER === "postgres" &&
      method === "POST" &&
      /^\/api\/v1\/invitations\/(?:[a-f0-9-]{36}|:id|\{id\})\/(?:reveal|revoke)$/.test(
        path,
      ))
  );
}
export function requireBackendOperation(
  env: Bindings,
  method: string,
  path: string,
) {
  if (!backendAllows(env, method, path))
    throw new AppError(
      "database_feature_unavailable",
      503,
      "此数据库后端尚未实现该操作。",
    );
}
export function backendOperations(env: Bindings) {
  return implementedOperations.filter((operation) =>
    backendAllows(env, operation.method, operation.path),
  );
}

export function backendOpenAPI(env: Bindings) {
  if (env.DATABASE_PROVIDER !== "postgres") return openapi;
  return {
    ...openapi,
    paths: Object.fromEntries(
      Object.entries(openapi.paths)
        .map(([path, methods]) => [
          path,
          Object.fromEntries(
            Object.entries(methods).filter(([method]) =>
              backendAllows(env, method.toUpperCase(), path),
            ),
          ),
        ])
        .filter(([, methods]) => Object.keys(methods).length),
    ),
  };
}
