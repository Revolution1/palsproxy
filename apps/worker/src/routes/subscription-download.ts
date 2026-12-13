import { subscriptionFilename, subscriptionTargetSchema } from "@palsproxy/contracts";
import { appOrigin } from "../auth/config.ts";
import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { SubscriptionDownload } from "../services/subscription-download.ts";
import { distributionClientIP } from "../services/client-ip.ts";
import { AppError } from "../services/errors.ts";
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
      parsedTarget.data,
    );
    const format = result.target === "surge" ? "conf" : result.target === "sing-box" ? "json" : "yaml";
    c.header("Content-Type", format === "conf" ? "text/plain; charset=utf-8" : format === "json" ? "application/json; charset=utf-8" : "text/yaml; charset=utf-8");
    const filename = subscriptionFilename(result.name);
    const encoded = encodeURIComponent(filename).replace(/['()*]/g, char =>
      "%" + char.charCodeAt(0).toString(16).toUpperCase());
    const fallback = /^[A-Za-z0-9._-]+$/.test(filename) ? filename : "PalsProxy";
    c.header("Content-Disposition", `attachment; filename=${fallback}; filename*=UTF-8''${encoded}`);
    // Preserve only the validated format in the admitted managed-update URL.
    const text = result.target === "surge"
      ? `#!MANAGED-CONFIG ${appOrigin(c.env, c.req.url)}/api/v1/subscription-download/${encodeURIComponent(c.req.param("token"))}${parsedTarget.data ? `?target=${parsedTarget.data}` : ""} interval=43200 strict=true\n${result.text}`
      : result.text;
    return c.body(text);
  } catch (error) {
    if (error instanceof AppError && error.status === 429)
      c.header("Retry-After", "60");
    throw error;
  }
});
