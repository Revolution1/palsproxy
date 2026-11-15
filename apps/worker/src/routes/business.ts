import { admitBusinessRequest } from "../repositories/invitations.ts";
import { UsageBudgetRepository } from "../repositories/usage-budgets.ts";
import type { Context } from "hono";
import type { KeyScope } from "@palsproxy/contracts";
import type { AppEnv } from "../types.ts";
import { principal } from "../services/principal.ts";
import { authStore } from "../repositories/identity.ts";
import { digest } from "../services/setup.ts";
import { nowSeconds } from "../services/auth.ts";
import { AppError } from "../services/errors.ts";
export const businessPrincipal = async (
  c: Context<AppEnv>,
  scope?: KeyScope,
) => {
  const p = await principal(c, scope),
    repo = authStore(c.env),
    kind = c.req.method === "GET" ? "read" : "write";
  try {
    await repo.limit(
      await digest("business:" + kind + ":" + p.id),
      nowSeconds(),
      60,
      kind === "read" ? 300 : 60,
    );
  } catch (e) {
    if (e instanceof AppError && e.status === 429)
      c.header("Retry-After", "60");
    throw e;
  }
  // Keep authentication and the governance recovery path reachable at zero capacity.
  const exempt =
    c.req.path.startsWith("/api/v1/admin/") ||
    c.req.path.startsWith("/api/v1/auth/");
  if (!exempt && !c.get("usageCounted")) {
    if (c.env.DATABASE_PROVIDER === "postgres")
      await admitBusinessRequest(c.env, p);
    else await new UsageBudgetRepository(c.env.DB).admit("requests");
    c.set("usageCounted", true);
  }
  return { ...p, request_id: c.get("requestId") };
};
