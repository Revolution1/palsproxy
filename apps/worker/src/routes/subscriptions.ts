import { withDatabaseBudget } from "../database/budget.ts";
import { SubscriptionGenerationRequest } from "../services/subscription-generation-request.ts";
import { SubscriptionGenerationService } from "../services/subscription-generation.ts";
import { SubscriptionGenerationHistory } from "../services/subscription-generation-history.ts";
import { SubscriptionSourceUpdatesService } from "../services/subscription-source-updates.ts";
import { SubscriptionFailureService } from "../services/subscription-failures.ts";
import { SubscriptionRestoreService } from "../services/subscription-restore.ts";
import { SubscriptionHistoryService } from "../services/subscription-history.ts";
import { distributionClientIP } from "../services/client-ip.ts";
import { SubscriptionConfigurationService } from "../services/subscription-configuration.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  quotaAdjustmentSchema,
  subscriptionInputSchema,
  subscriptionConfigurationRequestSchema,
  subscriptionRestoreRequestSchema,
  builtinPreviewInputSchema,
  subscriptionCloneSchema,
  subscriptionListFiltersSchema,
  validationIssues,
  subscriptionStatusSchema,
  z,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { SubscriptionService } from "../services/subscriptions.ts";
import { RecipePreviewService } from "../services/recipe-preview.ts";
import { businessPrincipal } from "./business.ts";
import { body, id, revision, cursor } from "./input.ts";
import { AppError } from "../services/errors.ts";
import { appOrigin } from "../auth/config.ts";
import { subscriptionLinkRoutes } from "./subscription-links.ts";
export const subscriptionRoutes = new Hono<AppEnv>();
for (const path of ["/subscriptions", "/subscriptions/*"])
  subscriptionRoutes.use(
    path,
    bodyLimit({
      maxSize: 262144,
      onError: () => {
        throw new AppError("request_too_large", 413, "请求超过 256 KB。");
      },
    }),
  );
subscriptionRoutes.get("/subscriptions", async (c) => {
  const principal = await businessPrincipal(c, "authenticated");
  const { cursor: _cursor, ...filters } = c.req.query();
  const parsed = subscriptionListFiltersSchema.safeParse(filters);
  if (!parsed.success)
    throw new AppError("invalid_input", 400, "订阅筛选无效。", false, validationIssues(parsed.error.issues));
  return c.json(await new SubscriptionService(c.env, principal).list(cursor(c), parsed.data));
});
subscriptionRoutes.route("/", subscriptionLinkRoutes);
subscriptionRoutes.post("/subscriptions/preview", async (c) =>
  c.json(await new RecipePreviewService(c.env, await businessPrincipal(c, "authenticated"))
    .builtin(await body(c, builtinPreviewInputSchema))),
);
subscriptionRoutes.post("/subscriptions/:id/configuration", async(c) => {
  const principal=await businessPrincipal(c,"authenticated");
  const { target } = await body(c, subscriptionConfigurationRequestSchema);
  c.header("Cache-Control","private, no-store, max-age=0");
  c.header("CDN-Cache-Control","no-store");
  c.header("Cloudflare-CDN-Cache-Control","no-store");
  return c.json(await new SubscriptionConfigurationService(c.env,principal).full(id(c),distributionClientIP(c.req.raw,c.env) ?? undefined,target));
});
subscriptionRoutes.post("/subscriptions/:id/configuration-preview", async(c) => {
  const principal = await businessPrincipal(c,"authenticated");
  const { target } = await body(c, subscriptionConfigurationRequestSchema);
  c.header("Cache-Control","no-store");
  return c.json(await new SubscriptionConfigurationService(c.env,principal).preview(id(c),target));
});
subscriptionRoutes.post("/subscriptions/:id/history/:historyId/restore", async c => {
 const input=await body(c,subscriptionRestoreRequestSchema);
 return c.json(await new SubscriptionRestoreService(c.env,await businessPrincipal(c,"authenticated")).restore(id(c),id(c,"historyId"),revision(c),input.preview_token,c.req.header("Idempotency-Key")));
});
subscriptionRoutes.post("/subscriptions/:id/history/:historyId/restore-preview", async c => {
 await body(c,z.object({}).strict());
 c.header("Cache-Control","private, no-store, max-age=0");
 c.header("CDN-Cache-Control","no-store");
 return c.json(await new SubscriptionRestoreService(c.env,await businessPrincipal(c,"authenticated")).preview(id(c),id(c,"historyId")));
});
subscriptionRoutes.post("/subscriptions/:id/generation-requests",async c=>{
 await body(c,z.object({}).strict());const subscriptionId=id(c);
 const result=await new SubscriptionGenerationRequest(c.env,await businessPrincipal(c,"authenticated")).request(subscriptionId,revision(c),c.req.header("Idempotency-Key"));
 try {c.executionCtx.waitUntil(withDatabaseBudget(c.env,"ordinary",env=>new SubscriptionGenerationService(env).runRequested(subscriptionId)).catch(()=>{}));}catch {/* The durable request can also be claimed by Cron. */}
 return c.json(result,202);
});
subscriptionRoutes.get("/subscriptions/:id/generations",async c=>c.json(await new SubscriptionGenerationHistory(c.env,await businessPrincipal(c,"authenticated")).list(id(c),c.req.query("cursor")??"")));
subscriptionRoutes.get("/subscriptions/:id/source-updates",async c=>c.json(await new SubscriptionSourceUpdatesService(c.env,await businessPrincipal(c,"authenticated")).list(id(c),c.req.query("cursor")??"")));
subscriptionRoutes.get("/subscriptions/:id/failures",async c=>c.json(await new SubscriptionFailureService(c.env,await businessPrincipal(c,"authenticated")).list(id(c),c.req.query("cursor")??"")));
subscriptionRoutes.get("/subscriptions/:id/history",async(c)=>c.json((await new SubscriptionHistoryService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),c.req.query("cursor")??"")).list!));
subscriptionRoutes.get("/subscriptions/:id/history/:historyId",async(c)=>c.json((await new SubscriptionHistoryService(c.env,await businessPrincipal(c,"authenticated")).read(id(c),"",id(c,"historyId"))).detail!));
subscriptionRoutes.get("/subscriptions/:id", async (c) =>
  c.json(
    await new SubscriptionService(
      c.env,
      await businessPrincipal(c, "authenticated"),
    ).detail(id(c)),
  ),
);
subscriptionRoutes.get("/subscriptions/:id/link", async (c) => {
  const origin = appOrigin(c.env, c.req.url);
  const result = await new SubscriptionService(
    c.env,
    await businessPrincipal(c, "authenticated"),
  ).link(id(c));
  return c.json({
    url: origin + "/api/v1/subscription-download/" + result.token,
    revision: result.revision,
    status: result.status,
  });
});
subscriptionRoutes.post("/subscriptions", async (c) => {
  const service = new SubscriptionService(
    c.env,
    await businessPrincipal(c, "authenticated"),
  );
  return c.json(
    await service.create(
      await body(c, subscriptionInputSchema),
      c.req.header("Idempotency-Key"),
    ),
    201,
  );
});
subscriptionRoutes.put("/subscriptions/:id", async (c) => {
  const service = new SubscriptionService(
    c.env,
    await businessPrincipal(c, "authenticated"),
  );
  await service.update(
    id(c),
    revision(c),
    await body(c, subscriptionInputSchema),
  );
  return c.json({ ok: true });
});
subscriptionRoutes.post("/subscriptions/:id/quota-adjustments",async c=>{
  const service=new SubscriptionService(c.env,await businessPrincipal(c,"authenticated"));
  return c.json(await service.adjust(id(c),revision(c),await body(c,quotaAdjustmentSchema),c.req.header("Idempotency-Key")));
});
subscriptionRoutes.put("/subscriptions/:id/status", async (c) => {
  const service = new SubscriptionService(
    c.env,
    await businessPrincipal(c, "authenticated"),
  );
  await service.status(
    id(c),
    revision(c),
    (await body(c, subscriptionStatusSchema)).status,
  );
  return c.json({ ok: true });
});
subscriptionRoutes.post("/subscriptions/:id/credentials/reset", async (c) => {
  const service = new SubscriptionService(
    c.env,
    await businessPrincipal(c, "authenticated"),
  );
  await body(c, z.object({}).strict());
  return c.json(await service.rotate(id(c), revision(c), c.req.header("Idempotency-Key")));
});

subscriptionRoutes.post("/subscriptions/:id/clone", async c => {
  const service = new SubscriptionService(c.env, await businessPrincipal(c, "authenticated"));
  const input = await body(c, subscriptionCloneSchema);
  return c.json(await service.clone(id(c), revision(c), input.name, c.req.header("Idempotency-Key")), 201);
});
subscriptionRoutes.delete("/subscriptions/:id", async c => {
  const service = new SubscriptionService(c.env, await businessPrincipal(c, "authenticated"));
  await service.remove(id(c), revision(c));
  return c.json({ ok: true });
});
