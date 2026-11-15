import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../types.ts";
import {instanceStore} from "../repositories/identity.ts";
import { authorizeSetup, initialize, systemStatus } from "../services/setup.ts";
import { AppError } from "../services/errors.ts";
export const systemRoutes = new Hono<AppEnv>();
systemRoutes.get("/system/status", async (c) =>
  c.json(
    await systemStatus(instanceStore(c.env), c.env.SETUP_SECRET),
  ),
);
systemRoutes.post(
  "/setup",
  async (c, next) => {
    const origin = c.req.header("Origin");
    if (origin && origin !== new URL(c.req.url).origin)
      throw new AppError("origin_not_allowed", 403, "请从当前实例发起初始化。");
    await authorizeSetup(c.env.SETUP_SECRET, c.req.header("Authorization"));
    if (
      !c.req
        .header("Content-Type")
        ?.toLowerCase()
        .startsWith("application/json")
    )
      throw new AppError("invalid_input", 400, "请求需要 JSON 格式。");
    await next();
  },
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
  async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw new AppError("invalid_input", 400, "请求不是有效 JSON。");
    }
    const result = await initialize(
      instanceStore(c.env, c.get("requestId")),
      body,
      c.req.header("Idempotency-Key"),
    );
    return c.json(result, result.replayed ? 200 : 201);
  },
);
