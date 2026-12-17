import { candidateHeader } from "@palsproxy/contracts";
import { verifyCandidate } from "../services/agent-rollout.ts";
import { AgentControlSnapshotService } from "../services/agent-control-snapshot.ts";
import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { AgentConfigService } from "../services/agent-configs.ts";
import { AppError } from "../services/errors.ts";
export const agentConfigRoutes = new Hono<AppEnv>();
agentConfigRoutes.get("/agent/configuration", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    return c.json(
      await new AgentConfigService(c.env).read(c.req.header("Authorization")),
    );
  } catch (error) {
    if (error instanceof AppError && error.status === 429)
      c.header("Retry-After", "60");
    throw error;
  }
});

agentConfigRoutes.get("/agent/control-snapshot", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    const reply = await new AgentControlSnapshotService(c.env).read(
      c.req.header("Authorization"),
    );
    const version = c.req.header(candidateHeader);
    if (
      version &&
      (await verifyCandidate(c.env, reply.configuration.machine_id, version))
    )
      c.header(candidateHeader, version);
    return c.json(reply);
  } catch (error) {
    if (error instanceof AppError && error.status === 429)
      c.header("Retry-After", "60");
    throw error;
  }
});
