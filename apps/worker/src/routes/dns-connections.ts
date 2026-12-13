import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  dnsConnectionCreateSchema,
  dnsConnectionRotateSchema,
  dnsConnectionRevokeSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { body, id, revision } from "./input.ts";
import { DNSConnectionsService } from "../services/dns-connections.ts";
import { AppError } from "../services/errors.ts";
export const dnsConnectionRoutes = new Hono<AppEnv>();
dnsConnectionRoutes.use(
  "/dns-connections/*",
  bodyLimit({
    maxSize: 16384,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求过大。");
    },
  }),
);
dnsConnectionRoutes.get("/dns-connections", async (c) =>
  c.json(
    await new DNSConnectionsService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).list(c.req.query("cursor") ?? ""),
  ),
);
dnsConnectionRoutes.get("/dns-connections/:id", async (c) =>
  c.json(
    await new DNSConnectionsService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).read(id(c)),
  ),
);
dnsConnectionRoutes.post(
  "/dns-connections",
  bodyLimit({
    maxSize: 16384,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求过大。");
    },
  }),
  async (c) =>
    c.json(
      await new DNSConnectionsService(
        c.env,
        await businessPrincipal(c, "authenticated"),
      ).create(
        await body(c, dnsConnectionCreateSchema),
        c.req.header("Idempotency-Key"),
      ),
      201,
    ),
);
dnsConnectionRoutes.put("/dns-connections/:id/credential", async (c) =>
  c.json(
    await new DNSConnectionsService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).rotate(
      id(c),
      revision(c),
      await body(c, dnsConnectionRotateSchema),
      c.req.header("Idempotency-Key"),
    ),
  ),
);
dnsConnectionRoutes.post("/dns-connections/:id/revoke", async (c) => {
  await body(c, dnsConnectionRevokeSchema);
  return c.json(
    await new DNSConnectionsService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).revoke(id(c), revision(c), c.req.header("Idempotency-Key")),
  );
});
