import {
  observedPublicIP,
  observedRegion,
} from "../services/machine-heartbeats.ts";
import { AgentExchangeService } from "../services/agent-exchange.ts";
import {
  notificationsEnabled,
  pendingDiagnostics,
} from "../services/agent-diagnostics.ts";
import { observeRollout } from "../services/agent-rollout.ts";
import {
  notificationsHeader,
  logQueryHeader,
  agentTelemetrySchema,
  agentVersionHeader,
  updateAckHeader,
} from "@palsproxy/contracts";
import { body } from "./input.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../types.ts";
import { AgentTelemetryService } from "../services/agent-telemetry.ts";
import { AppError } from "../services/errors.ts";
export const agentTelemetryRoutes = new Hono<AppEnv>();
agentTelemetryRoutes.post(
  "/agent/telemetry",
  bodyLimit({
    maxSize: 16 * 1024 * 1024 + 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "上报请求过大。");
    },
  }),
  async (c) => {
    if (
      c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() !==
      "application/json"
    )
      throw new AppError("invalid_input", 400, "请求需要 JSON。");
    let input;
    try {
      input = await c.req.json();
    } catch {
      throw new AppError("invalid_input", 400, "请求需要 JSON。");
    }
    c.header("Cache-Control", "no-store");
    try {
      return c.json(
        await new AgentTelemetryService(c.env).receive(
          c.req.header("Authorization"),
          input,
          observedRegion(c.req.raw),
          observedPublicIP(c.req.raw, c.env),
        ),
      );
    } catch (error) {
      if (error instanceof AppError && error.status === 429)
        c.header("Retry-After", "60");
      throw error;
    }
  },
);

agentTelemetryRoutes.post(
  "/agent/exchange",
  bodyLimit({
    maxSize: 16 * 1024 * 1024 + 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "上报请求过大。");
    },
  }),
  async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      const input = await body(c, agentTelemetrySchema);
      const reply = await new AgentExchangeService(c.env).receive(
        c.req.header("Authorization"),
        input,
        observedRegion(c.req.raw),
        observedPublicIP(c.req.raw, c.env),
      );
      // Release metadata is independent of the strictly decoded control snapshot.
      const update = await observeRollout(
        c.env,
        input.heartbeat,
        input.presence,
        reply,
        c.req.header(updateAckHeader) === "1",
      );
      if (update?.grant) c.header(agentVersionHeader, update.grant);
      if (update?.ack) c.header(updateAckHeader, "1");
      if (reply.accepted && notificationsEnabled(c.env))
        c.header(notificationsHeader, "1");
      if (reply.accepted && c.req.header(logQueryHeader) === "1") {
        const hint = await pendingDiagnostics(
          c.env,
          reply.configuration.machine_id,
          input.heartbeat.boot_id,
        );
        if (hint) c.header(logQueryHeader, hint);
      }
      return c.json(reply);
    } catch (error) {
      if (error instanceof AppError && error.status === 429)
        c.header("Retry-After", "60");
      throw error;
    }
  },
);
