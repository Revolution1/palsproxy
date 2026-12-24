import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  upstreamRequestSchema,
  releasePolicySchema,
  releaseVersionSchema,
  patchPolicySchema,
  upgradePlanSchema,
  buildEventSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { body } from "./input.ts";
import { businessPrincipal } from "./business.ts";
import {
  saveReleasePolicy,
  permitsRelease,
  savePatchPolicy,
  siteUpgrade,
  reportBuild,
} from "../services/site-upgrade.ts";

import {
  availableUpdate,
  startUpstreamBuild,
} from "../services/available-update.ts";

export const upgradeRoutes = new Hono<AppEnv>();
upgradeRoutes.get("/admin/site-upgrade/available", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(
    await availableUpdate(c.env, await businessPrincipal(c, "authenticated")),
  );
});
upgradeRoutes.post(
  "/admin/site-upgrade/upstream",
  bodyLimit({ maxSize: 512 }),
  async (c) =>
    c.json(
      await startUpstreamBuild(
        c.env,
        await businessPrincipal(c, "authenticated"),
        await body(c, upstreamRequestSchema),
      ),
    ),
);
upgradeRoutes.get("/admin/site-upgrade", async (c) =>
  c.json(await siteUpgrade(c.env, await businessPrincipal(c, "authenticated"))),
);
upgradeRoutes.put(
  "/admin/site-upgrade/channel",
  bodyLimit({ maxSize: 512 }),
  async (c) =>
    c.json(
      await saveReleasePolicy(
        c.env,
        await businessPrincipal(c, "authenticated"),
        await body(c, releasePolicySchema),
      ),
    ),
);
upgradeRoutes.put(
  "/admin/site-upgrade/patches",
  bodyLimit({ maxSize: 512 }),
  async (c) =>
    c.json(
      await savePatchPolicy(
        c.env,
        await businessPrincipal(c, "authenticated"),
        await body(c, patchPolicySchema),
      ),
    ),
);
upgradeRoutes.post(
  "/admin/site-upgrade",
  bodyLimit({ maxSize: 2048 }),
  async (c) =>
    c.json(
      await siteUpgrade(
        c.env,
        await businessPrincipal(c, "authenticated"),
        await body(c, upgradePlanSchema),
      ),
    ),
);

// Build receipts must survive session loss and use a separate, site-scoped secret.
export const buildCallback = new Hono<AppEnv>();
buildCallback.get("/release-allowed", async (c) => {
  c.header("Cache-Control", "no-store");
  const v = releaseVersionSchema.safeParse(c.req.query("version"));
  if (!v.success) return c.body(null, 400);
  return c.json({
    allowed: await permitsRelease(
      c.env,
      v.data,
      c.req.header("PalsProxy-Build"),
      c.req.header("PalsProxy-Deployment"),
    ),
  });
});
buildCallback.post("/site-upgrade", bodyLimit({ maxSize: 1024 }), async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(
    await reportBuild(
      c.env,
      c.req.header("Authorization"),
      await body(c, buildEventSchema),
    ),
  );
});
