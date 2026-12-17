import { routePath } from "hono/route";
import { withDatabaseBudget } from "../database/budget.ts";
import type { Bindings } from "../types.ts";
import { admitBusinessRequest } from "../repositories/invitations.ts";
import { UsageBudgetRepository } from "../repositories/usage-budgets.ts";
import type { Context } from "hono";
import type { AppEnv } from "../types.ts";
import { principal } from "../services/principal.ts";
import { authStore } from "../repositories/identity.ts";
import { digest } from "../services/setup.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
export const businessPrincipal = async (
  c: Context<AppEnv>,
  access?: "authenticated",
) => {
  const p = await principal(c, access);
  const kind = c.req.method === "GET" ? "read" : "write";
  const exempt = c.req.path.startsWith("/api/v1/admin/") ||
    c.req.path.startsWith("/api/v1/auth/");
  const machineRead = kind === "read" && c.env.DATABASE_PROVIDER !== "postgres" &&
    ["/api/v1/machines", "/api/v1/machines/:id"].includes(routePath(c));
  const count = async (env: Bindings) => {
    try {
      await authStore(env).limit(
        await digest("business:" + kind + ":" + p.id),
        nowSeconds(), 60, kind === "read" ? 300 : 60, machineRead,
      );
    } catch (e) {
      if (e instanceof AppError && e.status === 429) c.header("Retry-After", "60");
      throw e;
    }
    if (!exempt && !c.get("usageCounted")) {
      if (env.DATABASE_PROVIDER === "postgres") await admitBusinessRequest(env, p);
      else await new UsageBudgetRepository(env.DB).admit("requests");
      c.set("usageCounted", true);
    }
  };
  // Scope only the two counters. Other writes on a GET still require ordinary admission.
  if (machineRead)
    await withDatabaseBudget(c.env, "reads", count);
  else await count(c.env);
  if (c.req.method === "GET" && c.req.header("X-Workspace-Preview") === "1")
    c.header("X-Workspace-Actor", p.id);
  return { ...p, request_id: c.get("requestId") };
};
