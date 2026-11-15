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
    const result = await new SubscriptionDownload(c.env).generate(
      c.req.param("token"),
      distributionClientIP(c.req.raw, c.env) ?? undefined,
    );
    const format = result.target === "surge" ? "conf" : result.target === "sing-box" ? "json" : "yaml";
    c.header("Content-Type", format === "conf" ? "text/plain; charset=utf-8" : format === "json" ? "application/json; charset=utf-8" : "text/yaml; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="palsproxy.${format}"`);
    // Only an admitted link download receives its own managed-update URL. Never reflect query parameters.
    const text = result.target === "surge"
      ? `#!MANAGED-CONFIG ${appOrigin(c.env, c.req.url)}/api/v1/subscription-download/${encodeURIComponent(c.req.param("token"))} interval=43200 strict=true\n${result.text}`
      : result.text;
    return c.body(text);
  } catch (error) {
    if (error instanceof AppError && error.status === 429)
      c.header("Retry-After", "60");
    throw error;
  }
});
