import { withDatabaseBudget } from "../database/budget.ts";
import { nodeMetadataSchema } from "@palsproxy/contracts";
import { SourceNodeMetadataService } from "../services/source-node-metadata.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  sourceUpstreamSchema,
  sourceImportSettingsSchema,
  z,
  sourceCreateSchema,
  sourceEditSchema,
  sourceRecordSchema,
  sourceListFiltersSchema,
  validationIssues,
  nodesInputSchema,
  sourceLifecycleInputSchema,
  sourceNodeCreateSchema,
  sourceNodeUpdateSchema,
  sourceNodeDeleteSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { SourceService } from "../services/sources.ts";
import { SourceLifecycleService } from "../services/source-lifecycle.ts";
import { SourceNodeService } from "../services/source-nodes.ts";
import { SourceHistoryService } from "../services/source-history.ts";
import { AppError } from "../services/errors.ts";
import { businessPrincipal } from "./business.ts";
import { body, revision, id, cursor } from "./input.ts";
export const sourceRoutes = new Hono<AppEnv>();
for (const path of ["/sources", "/sources/*"])
  sourceRoutes.use(
    path,
    bodyLimit({
      maxSize: 131072,
      onError: () => {
        throw new AppError("request_too_large", 413, "请求超过 128 KB。");
      },
    }),
  );
sourceRoutes.get("/sources", async (c) => {
  const caller = await businessPrincipal(c, "sources:read");
  const { cursor: _cursor, ...filters } = c.req.query();
  const parsed = sourceListFiltersSchema.safeParse(filters);
  if (!parsed.success)
    throw new AppError(
      "invalid_input",
      400,
      "来源筛选无效。",
      false,
      validationIssues(parsed.error.issues),
    );
  return c.json(
    await new SourceService(c.env, caller).list(
      cursor(c),
      parsed.data.owner_id,
      parsed.data,
    ),
  );
});
sourceRoutes.get("/sources/:id", async (c) =>
  c.json(
    await new SourceService(
      c.env,
      await businessPrincipal(c, "sources:read"),
    ).get(id(c)),
  ),
);
sourceRoutes.get("/sources/:id/impact", async (c) =>
  c.json(
    await new SourceLifecycleService(
      c.env,
      await businessPrincipal(c, "sources:read"),
    ).impact(id(c)),
  ),
);
sourceRoutes.put("/sources/:id/lifecycle", async (c) => {
  const p = await businessPrincipal(c, "sources:write"),
    input = await body(c, sourceLifecycleInputSchema);
  await new SourceLifecycleService(c.env, p).update(
    id(c),
    revision(c),
    input.action,
    input.impact_token,
  );
  return c.json({ ok: true });
});
sourceRoutes.post("/sources", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  const source = await s.create(
    await body(c, sourceCreateSchema),
    c.req.header("Idempotency-Key"),
  );
  if (source.remote?.sync?.state === "queued") {
    const syncId = source.remote.sync.id;
    // In Workers, this runs after the saved response. Persisted jobs survive interruption.
    // app.request unit tests have no execution context; the scheduler can also drain them.
    try {
      c.executionCtx.waitUntil(
        withDatabaseBudget(c.env,"ordinary",env=>SourceService.runSyncJob(env, syncId)).catch(() => {}),
      );
    } catch {
      /* No execution context outside Workers. */
    }
  }
  return c.json(source, 201);
});
sourceRoutes.patch("/sources/:id", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  await s.update(id(c), revision(c), await body(c, sourceEditSchema));
  return c.json({ ok: true });
});
sourceRoutes.put("/sources/:id/nodes", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  await s.replace(id(c), revision(c), (await body(c, nodesInputSchema)).nodes);
  return c.json({ ok: true });
});
sourceRoutes.get("/sources/:id/nodes/:nodeId", async (c) =>
  c.json(
    await new SourceNodeService(
      c.env,
      await businessPrincipal(c, "sources:read"),
    ).getNode(id(c), id(c, "nodeId")),
  ),
);
sourceRoutes.get("/sources/:id/history", async (c) =>
  c.json(
    await new SourceHistoryService(
      c.env,
      await businessPrincipal(c, "sources:read"),
    ).history(id(c), c.req.query("cursor")),
  ),
);
sourceRoutes.get("/sources/:id/nodes/:nodeId/impact", async (c) =>
  c.json(
    await new SourceNodeService(
      c.env,
      await businessPrincipal(c, "sources:read"),
    ).nodeImpact(id(c), id(c, "nodeId")),
  ),
);
sourceRoutes.post("/sources/:id/nodes", async (c) => {
  const service = new SourceNodeService(
      c.env,
      await businessPrincipal(c, "sources:write"),
    ),
    input = await body(c, sourceNodeCreateSchema);
  return c.json(
    await service.addNode(
      id(c),
      revision(c),
      input.node,
      c.req.header("Idempotency-Key"),
    ),
    201,
  );
});
sourceRoutes.put("/sources/:id/nodes/:nodeId", async (c) => {
  const service = new SourceNodeService(
      c.env,
      await businessPrincipal(c, "sources:write"),
    ),
    input = await body(c, sourceNodeUpdateSchema);
  return c.json(
    await service.updateNode(
      id(c),
      id(c, "nodeId"),
      revision(c),
      input.node,
      input.impact_token,
    ),
  );
});
sourceRoutes.delete("/sources/:id/nodes/:nodeId", async (c) => {
  const service = new SourceNodeService(
      c.env,
      await businessPrincipal(c, "sources:write"),
    ),
    input = await body(c, sourceNodeDeleteSchema);
  await service.deleteNode(
    id(c),
    id(c, "nodeId"),
    revision(c),
    input.impact_token,
  );
  return c.json({ ok: true });
});
sourceRoutes.put("/sources/:id/record", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  await s.record(id(c), revision(c), await body(c, sourceRecordSchema));
  return c.json({ ok: true });
});

sourceRoutes.put("/sources/:id/import-settings", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  await s.importSettings(
    id(c),
    revision(c),
    await body(c, sourceImportSettingsSchema),
  );
  return c.json({ ok: true });
});
sourceRoutes.post("/sources/:id/refresh", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  await body(c, z.object({}).strict());
  await s.refresh(id(c), revision(c));
  return c.json({ ok: true });
});
sourceRoutes.put("/sources/:id/upstream", async (c) => {
  const s = new SourceService(
    c.env,
    await businessPrincipal(c, "sources:write"),
  );
  const input = await body(c, sourceUpstreamSchema);
  await s.refresh(
    id(c),
    revision(c),
    input.url,
    input.upstream_headers,
  );
  return c.json({ ok: true });
});

sourceRoutes.put("/sources/:id/nodes/:nodeId/metadata", async (c) => {
  const service = new SourceNodeMetadataService(c.env, await businessPrincipal(c, "sources:write"));
  return c.json(await service.update(id(c), id(c, "nodeId"), revision(c), await body(c, nodeMetadataSchema), c.req.header("Idempotency-Key")));
});
