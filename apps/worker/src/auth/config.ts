import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";
export function flag(value: string | undefined, fallback: boolean) {
  if (value === undefined) return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new AppError("auth_config_invalid", 503, "登录配置无效。");
}
export function authConfig(env: Bindings) {
  const revision = Number(env.AUTH_CONFIG_REVISION ?? "1");
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new AppError("auth_config_invalid", 503, "登录配置版本无效。");
  return {
    password: flag(env.AUTH_EMAIL_PASSWORD_ENABLED, false),
    github: flag(env.AUTH_GITHUB_ENABLED, true),
    revision,
  };
}
export function appOrigin(env: Bindings, requestUrl: string) {
  const incoming = new URL(requestUrl);
  const configured = env.APP_ORIGIN;
  let url: URL;
  try {
    url = new URL(configured ?? incoming.origin);
  } catch {
    throw new AppError("auth_config_invalid", 503, "请配置站点地址。");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (!configured && !local) ||
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    incoming.origin !== url.origin
  )
    throw new AppError("auth_config_invalid", 503, "站点地址与请求不匹配。");
  return url.origin;
}
export function githubReady(env: Bindings) {
  return !!(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim());
}
