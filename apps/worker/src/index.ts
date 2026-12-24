import { subscriptionTargetSchema } from "@palsproxy/contracts";
import {openAPIAssetPath,backendOperations,requireBackendOperation} from "./database/backend-capabilities.ts";
import { withDatabaseBudget } from "./database/budget.ts";
import {agentTelemetryRoutes} from './routes/agent-telemetry.ts';
import {sourceBodyBytes,sourceProtocolNames} from "@palsproxy/contracts";
import {certificateTaskRoutes} from "./routes/certificate-tasks.ts";
import {dnsMutationRoutes} from "./routes/dns-mutations.ts";
import {dnsBindingRoutes} from "./routes/dns-bindings.ts";
import {dnsOperationRoutes} from "./routes/dns-operations.ts";
import {nodeDNSPreviewRoutes} from "./routes/node-dns-previews.ts";
import {dnsConnectionRoutes} from "./routes/dns-connections.ts";
import {recipeRoutes} from "./routes/recipes.ts";
import { scheduled } from "./scheduled.ts";
import { agentPresenceRoutes } from "./routes/agent-presence.ts";
import { apiRelease } from "@palsproxy/contracts";
import { upgradeRoutes, buildCallback } from "./routes/site-upgrade.ts";
import { machineRoutes } from "./routes/machines.ts";
import { machineHeartbeatRoutes } from "./routes/machine-heartbeats.ts";
import { agentConfigRoutes } from "./routes/agent-configs.ts";
import { agentUsageRoutes } from "./routes/agent-usage.ts";
import { machineEnrollmentRoutes } from "./routes/machine-enrollment.ts";
import { distributionRoutes } from "./routes/distribution.ts";
import { sourceRoutes } from "./routes/sources.ts";
import { subscriptionRoutes } from "./routes/subscriptions.ts";
import { subscriptionDownloadRoutes } from "./routes/subscription-download.ts";
import { Hono } from "hono";
import {
  implementedOperations,
  type HealthResponse,
} from "@palsproxy/contracts";
import type { AppEnv } from "./types.ts";
import { systemRoutes } from "./routes/system.ts";
import { SubscriptionPreviewFormatError } from "./services/subscription-errors.ts";
import { UpstreamHttpError } from "./adapters/source-fetch.ts";
import { AppError, ReleaseRateLimitError, usageConstraintError, governanceConstraintError } from "./services/errors.ts";
import { diagnosticRoutes } from "./routes/diagnostics.ts";
import { authRoutes } from "./routes/auth.ts";
import { circleRoutes } from "./routes/circle.ts";
import { installationScript } from "./routes/install.ts";
const app = new Hono<AppEnv>();
app.get("/api/install/agent.sh", c => installationScript(c.env, c.req.url, "agent"));
app.get("/api/install/egress.sh", c => installationScript(c.env, c.req.url, "egress"));
app.route("/api/internal", buildCallback);
app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Request-Id", c.get("requestId"));
  requireBackendOperation(c.env,c.req.method,c.req.path);
  const original = c.env;
  const pool = c.req.path.startsWith("/api/v1/admin/") || c.req.path.startsWith("/api/v1/auth/") || c.req.path.startsWith("/api/v1/setup") || c.req.path === "/api/v1/system/status" ? "recovery" : "ordinary";
  const agentReport = c.req.method === "POST" && ["/api/v1/agent/heartbeat", "/api/v1/agent/usage"].includes(c.req.path);
  await withDatabaseBudget(original, pool, async env => {
    c.env = env;
    try { await next(); } finally { c.env = original; }
  }, agentReport);
});
app.get("/api/health", (c) =>
  c.json({
    service: "palsproxy",
    status: "ok",
    apiVersion: "v1",
  } satisfies HealthResponse),
);
app.get("/api/v1/capabilities", (c) =>
  c.json({
    api_version: "v1",
    schema_version: 1,
    release: apiRelease,
    bundled_agent_version: c.env.BUNDLED_AGENT_VERSION || null,
    uploaded_at: c.env.PP_VERSION?.timestamp,
    operations: backendOperations(c.env),
    source_inputs: {
      kinds: ["manual", "subscription_url"],
      protocols: sourceProtocolNames,
      shadowsocks_plugins: ["obfs", "v2ray-plugin", "shadow-tls", "restls"],
      max_nodes_per_source: 100,
    },
    client_targets: subscriptionTargetSchema.options,
    script_sdk_versions: c.env.RECIPE_RUNNER ? ["1"] : [],
    authentication: { sessions: true, api_keys: true },
    size_limits: { setup_body_bytes: 4096, source_body_bytes: sourceBodyBytes },
  }),
);
app.get("/api/v1/openapi.json", async (c) => {
  const url = new URL(openAPIAssetPath(c.env), c.req.url);
  const asset = await c.env.ASSETS?.fetch(new Request(url));
  // A missing asset may be served as the SPA shell with status 200.
  if (
    asset?.status !== 200 ||
    !asset.body ||
    asset.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    throw new AppError("internal_error", 503, "接口文档不可用，请检查部署的静态资源。");
  return c.body(asset.body, 200, { "Content-Type": "application/json" });
});
app.route("/api/v1", recipeRoutes);
app.route("/api/v1", systemRoutes);
app.route("/api/v1", circleRoutes);
app.route("/api/v1", sourceRoutes);
app.route("/api/v1", subscriptionRoutes);
app.route("/api/v1", subscriptionDownloadRoutes);
app.route("/api/v1", distributionRoutes);
app.route("/api/v1", machineHeartbeatRoutes);
app.route("/api/v1", agentTelemetryRoutes);
app.route("/api/v1", diagnosticRoutes);
app.route("/api/v1", agentConfigRoutes);
app.route("/api/v1", certificateTaskRoutes);
app.route("/api/v1", agentUsageRoutes);
app.route("/api/v1", agentPresenceRoutes);
app.route("/api/v1", machineEnrollmentRoutes);
app.route("/api/v1", machineRoutes);
app.route("/api/v1", upgradeRoutes);
app.route("/api/v1", dnsConnectionRoutes);
app.route("/api/v1", nodeDNSPreviewRoutes);
app.route("/api/v1", dnsBindingRoutes);
app.route("/api/v1", dnsOperationRoutes);
app.route("/api/v1", dnsMutationRoutes);
app.route("/api/v1", authRoutes);
app.notFound((c) =>
  c.json(
    {
      error: {
        code: "not_found",
        message: "此接口尚未实现。",
        retryable: false,
        next_action: "读取 capabilities 确认当前可用操作。",
      },
      request_id: c.get("requestId"),
    },
    404,
  ),
);
app.onError((originalError, c) => {
  const error = governanceConstraintError(originalError) ?? usageConstraintError(originalError) ?? originalError;
  const known = error instanceof AppError;
  if (known && ["usage_budget_exceeded", "database_write_budget_exceeded"].includes(error.code))
    c.header("Retry-After", String(86400 - Math.floor(Date.now() / 1000) % 86400));
  if (known && error.code === "script_busy") c.header("Retry-After", "1");
  if (error instanceof ReleaseRateLimitError) c.header("Retry-After", String(error.retryAfter));
  return c.json(
    {
      error: {
        code: known ? error.code : "internal_error",
        message: known ? error.message : "请求未完成，请稍后重试。",
        retryable: known ? error.retryable : true,
        ...(known && error.fields?.length ? { fields: error.fields } : {}),
        ...(error instanceof SubscriptionPreviewFormatError ? { incompatible: error.incompatible } : {}),
        ...(error instanceof UpstreamHttpError ? { upstream_status: error.upstreamStatus } : {}),
        next_action:
          known && error.code.startsWith("release_check_")
            ? error.message
            : error instanceof UpstreamHttpError
            ? (error.retryable ? "请稍后重试上游下载。" : "请向服务商核对订阅地址与服务器下载权限。")
            : known && error.code === "traffic_range_too_large"
            ? "缩短查询时间范围后重试。"
            : known && error.status < 500
            ? "检查请求或实例状态。"
            : "检查部署配置后重试。",
      },
      request_id: c.get("requestId"),
    },
    known ? error.status : 500,
  );
});
export default Object.assign(app, { scheduled });

export { BackgroundTaskRunner } from "./adapters/background-task-runner.ts";

export { DatabaseBudget } from "./adapters/database-budget.ts";
