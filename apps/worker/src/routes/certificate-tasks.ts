import { certificateWorkflowStore } from "../repositories/certificate-workflow-store.ts";
import { CertificateRenewalsService } from "../services/certificate-renewals.ts";
import { certificateRenewalInputSchema } from "@palsproxy/contracts";
import { CertificateWorkflowsService } from "../services/certificate-workflows.ts";
import { automaticCertificateInputSchema } from "@palsproxy/contracts";
import { CertificateDeploymentsService } from "../services/certificate-deployments.ts";
import { CertificateOrderExecutionService } from "../services/certificate-order-execution.ts";
import { createMiddleware } from "hono/factory";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  certificateTaskCreateSchema,
  agentCertificateReceivedSchema,
  certificateSigningRequestSchema,
} from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { businessPrincipal } from "./business.ts";
import { body, id, revision } from "./input.ts";
import { CertificateTasksService } from "../services/certificate-tasks.ts";
import { AgentCertificateTasksService } from "../services/agent-certificate-tasks.ts";
import { AppError } from "../services/errors.ts";
export const certificateTaskRoutes = new Hono<AppEnv>();
const noStore = createMiddleware<AppEnv>(async (c, next) => {
  c.header("Cache-Control", "no-store");
  try {
    await next();
    if (c.error instanceof AppError && c.error.status === 429)
      c.header("Retry-After", "60");
  } catch (e) {
    if (e instanceof AppError && e.status === 429)
      c.header("Retry-After", "60");
    throw e;
  }
});
const path = "/machines/:id/nodes/:nodeId/certificate-tasks";
for (const route of [
  path,
  path + "/*",
  "/agent/certificate-tasks",
  "/agent/certificate-requests",
  "/agent/issued-certificates",
  "/agent/issued-certificates/*",
])
  certificateTaskRoutes.use(route, noStore);
const limit = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new AppError("request_too_large", 413, "请求过大。");
    },
  });
certificateTaskRoutes.get(
  "/machines/:id/nodes/:nodeId/certificate-renewal",
  noStore,
  async (c) =>
    c.json(
      await new CertificateRenewalsService(c.env).read(
        await businessPrincipal(c, "machines:read"),
        id(c),
        id(c, "nodeId"),
      ),
    ),
);
certificateTaskRoutes.put(
  "/machines/:id/nodes/:nodeId/certificate-renewal",
  noStore,
  limit(1024),
  async (c) =>
    c.json(
      await new CertificateRenewalsService(c.env).configure(
        await businessPrincipal(c, "machines:write"),
        id(c),
        id(c, "nodeId"),
        await body(c, certificateRenewalInputSchema),
      ),
    ),
);
certificateTaskRoutes.get(path, async (c) =>
  c.json(
    await new CertificateTasksService(c.env).latest(
      await businessPrincipal(c, "machines:read"),
      id(c),
      id(c, "nodeId"),
    ),
  ),
);
certificateTaskRoutes.post(
  path + "/:taskId/workflow/cancel",
  limit(1024),
  async (c) =>
    c.json(
      await certificateWorkflowStore(c.env).request(
        await businessPrincipal(c, "machines:write"),
        id(c),
        id(c, "nodeId"),
        id(c, "taskId"),
        revision(c),
      ),
    ),
);
certificateTaskRoutes.post(path + "/automatic", limit(4096), async (c) => {
  const p = await businessPrincipal(c, "machines:write"),
    input = await body(c, automaticCertificateInputSchema),
    { deploy, ...intent } = input,
    service = new CertificateWorkflowsService(c.env);
  await service.start(p, id(c), id(c, "nodeId"), intent, deploy);
  return c.json(
    await service.repo.publicStatus(
      p,
      id(c),
      id(c, "nodeId"),
      intent.request_id,
      true,
    ),
    201,
  );
});
certificateTaskRoutes.get(path + "/:taskId/workflow", async (c) =>
  c.json(
    await new CertificateWorkflowsService(c.env).repo.publicStatus(
      await businessPrincipal(c, "machines:read"),
      id(c),
      id(c, "nodeId"),
      id(c, "taskId"),
    ),
  ),
);
certificateTaskRoutes.post(
  path + "/:taskId/workflow/resume",
  limit(1024),
  async (c) => {
    const p = await businessPrincipal(c, "machines:write");
    return c.json(
      await new CertificateWorkflowsService(c.env).resume(
        p,
        id(c),
        id(c, "nodeId"),
        id(c, "taskId"),
        revision(c),
      ),
    );
  },
);
certificateTaskRoutes.post(path, limit(4096), async (c) =>
  c.json(
    await new CertificateTasksService(c.env).create(
      await businessPrincipal(c, "machines:write"),
      id(c),
      id(c, "nodeId"),
      await body(c, certificateTaskCreateSchema),
    ),
    201,
  ),
);
certificateTaskRoutes.get(path + "/:taskId", async (c) =>
  c.json(
    await new CertificateTasksService(c.env).repo.read(
      await businessPrincipal(c, "machines:read"),
      id(c),
      id(c, "nodeId"),
      id(c, "taskId"),
    ),
  ),
);
certificateTaskRoutes.post(path + "/:taskId/cancel", limit(1024), async (c) => {
  await new CertificateTasksService(c.env).repo.cancel(
    await businessPrincipal(c, "machines:write"),
    id(c),
    id(c, "nodeId"),
    id(c, "taskId"),
    revision(c),
  );
  return c.json({ ok: true });
});
certificateTaskRoutes.get("/agent/certificate-tasks", async (c) =>
  c.json(
    await new AgentCertificateTasksService(c.env).pending(
      c.req.header("Authorization"),
    ),
  ),
);
certificateTaskRoutes.post(
  "/agent/certificate-requests",
  limit(32768),
  async (c) =>
    c.json(
      await new AgentCertificateTasksService(c.env).submit(
        c.req.header("Authorization"),
        await body(c, certificateSigningRequestSchema),
      ),
    ),
);

certificateTaskRoutes.get(path + "/:taskId/order", async (c) =>
  c.json(
    await new CertificateOrderExecutionService(c.env).execute(
      await businessPrincipal(c, "machines:read"),
      id(c),
      id(c, "nodeId"),
      id(c, "taskId"),
      "read",
    ),
  ),
);
for (const action of ["start", "recover", "retry"] as const) {
  certificateTaskRoutes.post(
    path + "/:taskId/order/" + action,
    limit(1024),
    async (c) =>
      c.json(
        await new CertificateOrderExecutionService(c.env).execute(
          await businessPrincipal(
            c,
            action === "recover" ? "machines:read" : "machines:write",
          ),
          id(c),
          id(c, "nodeId"),
          id(c, "taskId"),
          action,
        ),
      ),
  );
}

certificateTaskRoutes.get("/agent/issued-certificates", async (c) =>
  c.json(
    await new AgentCertificateTasksService(c.env).issued(
      c.req.header("Authorization"),
    ),
  ),
);
certificateTaskRoutes.get("/agent/issued-certificates/:taskId", async (c) =>
  c.json(
    await new AgentCertificateTasksService(c.env).issued(
      c.req.header("Authorization"),
      id(c, "taskId"),
    ),
  ),
);

certificateTaskRoutes.post(
  "/agent/issued-certificates/:taskId/received",
  limit(2048),
  async (c) =>
    c.json(
      await new AgentCertificateTasksService(c.env).received(
        c.req.header("Authorization"),
        id(c, "taskId"),
        await body(c, agentCertificateReceivedSchema),
      ),
    ),
);

certificateTaskRoutes.get(path + "/:taskId/deployment", async (c) =>
  c.json(
    await new CertificateDeploymentsService(c.env).repo.read(
      await businessPrincipal(c, "machines:read"),
      id(c),
      id(c, "nodeId"),
      id(c, "taskId"),
    ),
  ),
);
certificateTaskRoutes.post(
  path + "/:taskId/deployment",
  limit(1024),
  async (c) =>
    c.json(
      await new CertificateDeploymentsService(c.env).select(
        await businessPrincipal(c, "machines:write"),
        id(c),
        id(c, "nodeId"),
        id(c, "taskId"),
        revision(c),
      ),
    ),
);

certificateTaskRoutes.get(path + "/:taskId/progress", async (c) =>
  c.json(
    await new CertificateDeploymentsService(c.env).repo.progress(
      await businessPrincipal(c, "machines:read"),
      id(c),
      id(c, "nodeId"),
      id(c, "taskId"),
    ),
  ),
);
