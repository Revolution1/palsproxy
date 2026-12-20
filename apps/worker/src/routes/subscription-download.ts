import { type SubscriptionTarget, subscriptionFormat, subscriptionMime, subscriptionFilename, subscriptionTargetSchema } from "@palsproxy/contracts";
import { appOrigin } from "../auth/config.ts";
import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { SubscriptionDownload } from "../services/subscription-download.ts";
import { distributionClientIP } from "../services/client-ip.ts";
import { AppError } from "../services/errors.ts";
// Explicit targets always win. Only a universal link negotiates its response.
export function detectClient(ua = "", accept = ""): Exclude<SubscriptionTarget, "auto"> {
  if (/quantumult(?:%20|\s)*x/i.test(ua)) return "quantumult-x";
  if (/surge(?:%20|\s)*mac|surge.*mac os/i.test(ua)) return "surge-mac";
  if (/surge/i.test(ua)) return "surge";
  if (/shadowrocket/i.test(ua)) return "shadowrocket";
  if (/stash/i.test(ua)) return "stash";
  if (/loon|decar/i.test(ua)) return "loon";
  if (/surfboard/i.test(ua)) return "surfboard";
  if (/egern/i.test(ua)) return "egern";
  if (/sing-?box/i.test(ua)) return "sing-box";
  if (/mihomo|clash|^meta$/i.test(ua)) return "clash-meta";
  if (/v2ray|v2box/i.test(ua)) return "v2ray";
  return /^application\/json\b/i.test(accept) ? "json" : "v2ray";
}
export const subscriptionDownloadRoutes = new Hono<AppEnv>();
subscriptionDownloadRoutes.all("/subscription-download/:token", async (c) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  c.header("CDN-Cache-Control", "no-store");
  c.header("Cloudflare-CDN-Cache-Control", "no-store");
  c.header("Pragma", "no-cache");
  c.header("Expires", "0");
  // HEAD, conditional and range requests must never become a cached credential-delivery path.
  if (c.req.method !== "GET") {
    c.header("Allow", "GET");
    return c.json(
      { error: { code: "method_not_allowed", message: "此链接仅支持 GET。" } },
      405,
    );
  }
  try {
    const requestedTarget = c.req.query("target");
    const parsedTarget = subscriptionTargetSchema.optional().safeParse(requestedTarget);
    if (!parsedTarget.success)
      throw new AppError("invalid_input", 400, "订阅输出格式无效。");
    const result = await new SubscriptionDownload(c.env).generate(
      c.req.param("token"),
      distributionClientIP(c.req.raw, c.env) ?? undefined,
      undefined,
      parsedTarget.data === "auto"
        ? detectClient(c.req.header("User-Agent"), c.req.header("Accept"))
        : parsedTarget.data,
    );
    c.header("Content-Type", subscriptionMime(subscriptionFormat(result.target)) + "; charset=utf-8");
    if (parsedTarget.data === "auto") c.header("Vary", "User-Agent, Accept");
    const filename = subscriptionFilename(result.name);
    const encoded = encodeURIComponent(filename).replace(/['()*]/g, char =>
      "%" + char.charCodeAt(0).toString(16).toUpperCase());
    const fallback = /^[A-Za-z0-9._-]+$/.test(filename) ? filename : "PalsProxy";
    c.header("Content-Disposition", `attachment; filename=${fallback}; filename*=UTF-8''${encoded}`);
    // Preserve only the validated format in the admitted managed-update URL.
    const text = result.target === "surge" || result.target === "surge-mac"
      ? `#!MANAGED-CONFIG ${appOrigin(c.env, c.req.url)}/api/v1/subscription-download/${encodeURIComponent(c.req.param("token"))}${parsedTarget.data ? `?target=${parsedTarget.data}` : ""} interval=43200 strict=true\n${result.text}`
      : result.text;
    if(result.info.standard)c.header("Subscription-Userinfo",result.info.standard);
    if(result.info.header)c.header("PalsProxy-Usage",result.info.header);
    return c.body(text);
  } catch (error) {
    if (error instanceof AppError && error.status === 429)
      c.header("Retry-After", "60");
    throw error;
  }
});
