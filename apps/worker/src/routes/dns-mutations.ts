import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  dnsMutationPreviewInputSchema,
  dnsMutationConfirmSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { body, id } from "./input.ts";
import { DNSMutationCommandsService } from "../services/dns-mutation-commands.ts";
import { AppError } from "../services/errors.ts";
export const dnsMutationRoutes = new Hono<AppEnv>();
const base = "/machines/:id/nodes/:nodeId";
const limit = bodyLimit({
  maxSize: 8192,
  onError: () => {
    throw new AppError("request_too_large", 413, "请求过大。");
  },
});
dnsMutationRoutes.get(base + "/dns-mutation-preview", async (c) =>
  c.json(
    await new DNSMutationCommandsService(
      c.env,
      await businessPrincipal(c, "machines:read"),
    ).read(id(c), id(c, "nodeId")),
  ),
);
dnsMutationRoutes.post(base + "/dns-mutation-preview", limit, async (c) =>
  c.json(
    await new DNSMutationCommandsService(
      c.env,
      await businessPrincipal(c, "machines:write"),
    ).preview(
      id(c),
      id(c, "nodeId"),
      await body(c, dnsMutationPreviewInputSchema),
    ),
  ),
);
dnsMutationRoutes.post(base + "/dns-mutation", limit, async (c) =>
  c.json(
    await new DNSMutationCommandsService(
      c.env,
      await businessPrincipal(c, "machines:write"),
    ).confirm(
      id(c),
      id(c, "nodeId"),
      await body(c, dnsMutationConfirmSchema),
      c.req.header("Idempotency-Key"),
    ),
  ),
);
