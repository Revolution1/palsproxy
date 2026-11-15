import { bodyLimit } from "hono/body-limit";
import { dnsBindingDetachSchema } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { id, body, revision } from "./input.ts";
import { DNSBindingsService } from "../services/dns-bindings.ts";
export const dnsBindingRoutes = new Hono<AppEnv>();
dnsBindingRoutes.get("/machines/:id/nodes/:nodeId/dns-binding", async (c) =>
  c.json(
    await new DNSBindingsService(
      c.env,
      await businessPrincipal(c, "machines:read"),
    ).read(id(c), id(c, "nodeId")),
  ),
);

dnsBindingRoutes.post(
  "/machines/:id/nodes/:nodeId/dns-binding/detach",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求过大。");
    },
  }),
  async (c) =>
    c.json(
      await new DNSBindingsService(
        c.env,
        await businessPrincipal(c, "machines:write"),
      ).detach(
        id(c),
        id(c, "nodeId"),
        revision(c),
        await body(c, dnsBindingDetachSchema),
        c.req.header("Idempotency-Key"),
      ),
    ),
);
