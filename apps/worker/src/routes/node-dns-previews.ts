import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { nodeDNSPreviewInputSchema } from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { body, id } from "./input.ts";
import { NodeDNSPreviewsService } from "../services/node-dns-previews.ts";
import { AppError } from "../services/errors.ts";
export const nodeDNSPreviewRoutes = new Hono<AppEnv>();
const path = "/machines/:id/nodes/:nodeId/dns-preview";
nodeDNSPreviewRoutes.get(path, async (c) =>
  c.json(
    await new NodeDNSPreviewsService(
      c.env,
      await businessPrincipal(c, "machines:read"),
    ).read(id(c), id(c, "nodeId")),
  ),
);
nodeDNSPreviewRoutes.post(
  path,
  bodyLimit({
    maxSize: 8192,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求过大。");
    },
  }),
  async (c) =>
    c.json(
      await new NodeDNSPreviewsService(
        c.env,
        await businessPrincipal(c, "machines:write"),
      ).preview(
        id(c),
        id(c, "nodeId"),
        await body(c, nodeDNSPreviewInputSchema),
      ),
    ),
);
