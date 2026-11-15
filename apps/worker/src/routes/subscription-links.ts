import { Hono, type Context } from "hono";
import {
  subscriptionLinkIdSchema,
  subscriptionLinkLabelSchema,
  subscriptionLinkStatusInputSchema,
  z,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { SubscriptionLinksService } from "../services/subscription-links.ts";
import { businessPrincipal } from "./business.ts";
import { body, id, revision } from "./input.ts";
import { appOrigin } from "../auth/config.ts";
import { AppError } from "../services/errors.ts";

export const subscriptionLinkRoutes = new Hono<AppEnv>();
function linkId(c: Context<AppEnv>) {
  const result = subscriptionLinkIdSchema.safeParse(c.req.param("linkId"));
  if (!result.success)
    throw new AppError("invalid_input", 400, "链接 ID 无效。");
  return result.data;
}
subscriptionLinkRoutes.get("/subscriptions/:id/links", async (c) =>
  c.json(
    await new SubscriptionLinksService(
      c.env,
      await businessPrincipal(c, "subscriptions:read"),
    ).list(id(c)),
  ),
);
subscriptionLinkRoutes.post("/subscriptions/:id/links", async (c) =>
  c.json(
    await new SubscriptionLinksService(
      c.env,
      await businessPrincipal(c, "subscriptions:links"),
    ).create(
      id(c),
      revision(c),
      await body(c, subscriptionLinkLabelSchema),
      c.req.header("Idempotency-Key"),
    ),
    201,
  ),
);
subscriptionLinkRoutes.patch("/subscriptions/:id/links/:linkId", async (c) => {
  await new SubscriptionLinksService(
    c.env,
    await businessPrincipal(c, "subscriptions:links"),
  ).rename(
    id(c),
    linkId(c),
    revision(c),
    await body(c, subscriptionLinkLabelSchema),
  );
  return c.json({ ok: true });
});
subscriptionLinkRoutes.put(
  "/subscriptions/:id/links/:linkId/status",
  async (c) => {
    await new SubscriptionLinksService(
      c.env,
      await businessPrincipal(c, "subscriptions:links"),
    ).status(
      id(c),
      linkId(c),
      revision(c),
      (await body(c, subscriptionLinkStatusInputSchema)).status,
    );
    return c.json({ ok: true });
  },
);
subscriptionLinkRoutes.post(
  "/subscriptions/:id/links/:linkId/reset",
  async (c) => {
    const service = new SubscriptionLinksService(
      c.env,
      await businessPrincipal(c, "subscriptions:links"),
    );
    await body(c, z.object({}).strict());
    await service.rotate(id(c), linkId(c), revision(c));
    return c.json({ ok: true });
  },
);
subscriptionLinkRoutes.get(
  "/subscriptions/:id/links/:linkId/secret",
  async (c) => {
    const result = await new SubscriptionLinksService(
      c.env,
      await businessPrincipal(c, "subscriptions:links"),
    ).secret(id(c), linkId(c));
    return c.json({
      url:
        appOrigin(c.env, c.req.url) +
        "/api/v1/subscription-download/" +
        result.token,
      revision: result.revision,
      status: result.status,
    });
  },
);
