import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  bootHeader,
  diagnosticAnswerSchema,
  diagnosticQuerySchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import {
  connectDiagnostics,
  answerDiagnostics,
  queryDiagnostics,
} from "../services/agent-diagnostics.ts";
import { AppError } from "../services/errors.ts";
import { businessPrincipal } from "./business.ts";
import { body, id } from "./input.ts";

export const diagnosticRoutes = new Hono<AppEnv>();
const limit = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new AppError("request_too_large", 413, "日志查询请求过大。");
    },
  });
diagnosticRoutes.post("/machines/:id/diagnostics", limit(1024), async (c) => {
  const owner = await businessPrincipal(c, "authenticated");
  return c.json(
    await queryDiagnostics(
      c.env,
      owner,
      id(c),
      await body(c, diagnosticQuerySchema),
      c.req.raw.signal,
    ),
  );
});
diagnosticRoutes.get("/agent/notifications", async (c) => {
  try {
    return await connectDiagnostics(c.env, c.req.raw, c.req.header(bootHeader));
  } catch (error) {
    if (error instanceof AppError && error.status === 429)
      c.header("Retry-After", "60");
    throw error;
  }
});
diagnosticRoutes.post("/agent/diagnostics", limit(16384), async (c) =>
  c.json(
    await answerDiagnostics(
      c.env,
      c.req.header("Authorization"),
      await body(c, diagnosticAnswerSchema),
    ),
  ),
);
