import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  dnsOperationRecoverySchema,
  dnsOperationConfirmSchema,
  dnsOperationActionSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { body, id, revision } from "./input.ts";
import { DNSOperationsService } from "../services/dns-operations.ts";
import { AppError } from "../services/errors.ts";
export const dnsOperationRoutes = new Hono<AppEnv>();
const path = "/machines/:id/nodes/:nodeId/dns-operation";
const limit = bodyLimit({
  maxSize: 4096,
  onError: () => {
    throw new AppError("request_too_large", 413, "请求过大。");
  },
});
dnsOperationRoutes.use(path, limit);
dnsOperationRoutes.use(path + "/*", limit);
dnsOperationRoutes.get(path, async (c) =>
  c.json(
    await new DNSOperationsService(
      c.env,
      await businessPrincipal(c, "machines:read"),
    ).latest(id(c), id(c, "nodeId")),
  ),
);
dnsOperationRoutes.post(path, async (c) =>
  c.json(
    await new DNSOperationsService(
      c.env,
      await businessPrincipal(c, "machines:write"),
    ).confirm(
      id(c),
      id(c, "nodeId"),
      await body(c, dnsOperationConfirmSchema),
      c.req.header("Idempotency-Key"),
    ),
  ),
);
dnsOperationRoutes.post(path + "/:operationId/retry", async (c) => {
  await body(c, dnsOperationActionSchema);
  return c.json(
    await new DNSOperationsService(
      c.env,
      await businessPrincipal(c, "machines:write"),
    ).retry(id(c), id(c, "nodeId"), id(c, "operationId"), revision(c)),
  );
});
dnsOperationRoutes.post(path + "/:operationId/cancel", async (c) => {
  await body(c, dnsOperationActionSchema);
  return c.json(
    await new DNSOperationsService(
      c.env,
      await businessPrincipal(c, "machines:write"),
    ).cancel(
      id(c),
      id(c, "nodeId"),
      id(c, "operationId"),
      revision(c),
      c.req.header("Idempotency-Key"),
    ),
  );
});

dnsOperationRoutes.post(path + "/:operationId/recover", async (c) =>
  c.json(
    await new DNSOperationsService(
      c.env,
      await businessPrincipal(c, "machines:write"),
    ).recover(
      id(c),
      id(c, "nodeId"),
      id(c, "operationId"),
      revision(c),
      await body(c, dnsOperationRecoverySchema),
    ),
  ),
);
