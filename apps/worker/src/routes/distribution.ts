import { AppError } from "../services/errors.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  distributionPolicySchema,
  sourceUsageBatchInputSchema,
  distributionMergeSchema,
  sourceSharingProposalSchema,
  sourceSharingSaveSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { DistributionService } from "../services/distribution.ts";
import { SourceUsageService } from "../services/source-usage.ts";
import { SourceSharingService } from "../services/source-sharing.ts";
import { businessPrincipal } from "./business.ts";
import { body, id, revision, cursor } from "./input.ts";
export const distributionRoutes = new Hono<AppEnv>();
distributionRoutes.use("/sources/:id/sharing*", bodyLimit({ maxSize: 131072, onError: () => { throw new AppError("request_too_large", 413, "请求超过 128 KB。"); } }));
distributionRoutes.post("/sources/:id/sharing/preview", async c => {
  const p = await businessPrincipal(c, "sources:share");
  return c.json(await new SourceSharingService(c.env, p).preview(id(c), await body(c, sourceSharingProposalSchema)));
});
distributionRoutes.put("/sources/:id/sharing", async c => {
  const p = await businessPrincipal(c, "sources:share");
  await new SourceSharingService(c.env, p).save(id(c), revision(c), await body(c, sourceSharingSaveSchema));
  return c.json({ ok: true });
});
distributionRoutes.post("/source-usage/summaries", bodyLimit({ maxSize: 8192, onError: () => { throw new AppError("request_too_large", 413, "请求超过 8 KB。"); } }), async (c) => {
  c.header("Cache-Control", "private, no-store");
  const p = await businessPrincipal(c, "sharing:usage:read");
  return c.json(await new SourceUsageService(c.env, p).summaries(await body(c, sourceUsageBatchInputSchema)));
});
distributionRoutes.get("/sources/:id/usage", async (c) => {
  c.header("Cache-Control", "private, no-store");
  return c.json(await new SourceUsageService(c.env, await businessPrincipal(c, "sharing:usage:read")).list(id(c), cursor(c)));
});
distributionRoutes.use(
  "/sources/:id/distribution*",
  bodyLimit({
    maxSize: 4096,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求超过 4 KB。");
    },
  }),
);
distributionRoutes.get("/sources/:id/distribution", async (c) =>
  c.json(
    await new DistributionService(
      c.env,
      await businessPrincipal(c, "sources:read"),
    ).get(id(c)),
  ),
);
distributionRoutes.put("/sources/:id/distribution", async (c) => {
  await new DistributionService(
    c.env,
    await businessPrincipal(c, "sources:policy"),
  ).set(id(c), revision(c), await body(c, distributionPolicySchema));
  return c.json({ ok: true });
});
distributionRoutes.post("/sources/:id/distribution/merge", async (c) => {
  const service = new DistributionService(
      c.env,
      await businessPrincipal(c, "sources:policy"),
    ),
    input = await body(c, distributionMergeSchema);
  await service.merge(
    id(c),
    revision(c),
    input.target_source_id,
    input.target_revision,
  );
  return c.json({ ok: true });
});
