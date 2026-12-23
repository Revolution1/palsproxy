import { z } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import { type Principal, requireManager } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { nowSeconds } from "../services/auth.ts";
import type { Bindings } from "../types.ts";

const row = z.object({
  revision: z.number().int().positive(),
  active_rules: z.string().nullable(),
  previous_rules: z.string().nullable(),
});

async function postgres(
  env: Bindings,
  action: "routing_rules_read" | "routing_rules_update",
  input: Record<string, unknown>,
  requestId?: string,
) {
  if (env.PG_IDENTITY_RPC)
    return env.PG_IDENTITY_RPC.call(action, input, z.unknown(), requestId);
  if (!env.PG)
    throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  return env.PG.transaction(
    async (tx) =>
      (
        await tx.first<{ result: unknown }>(
          "SELECT routing_rules_v1($1,$2::jsonb,$3) AS result",
          [action, JSON.stringify(input), requestId ?? null],
        )
      )?.result,
  );
}

export async function readRoutingRules(env: Bindings, history: boolean) {
  const data =
    env.DATABASE_PROVIDER === "postgres"
      ? await postgres(env, "routing_rules_read", { history })
      : await env.DB?.prepare(
          "SELECT revision,active_rules,CASE WHEN ? THEN previous_rules END AS previous_rules FROM routing_rules WHERE id=1",
        )
          .bind(Number(history))
          .first();
  return row.parse(data);
}

export async function saveRoutingRules(
  env: Bindings,
  p: Principal,
  revision: number,
  rules: string | null,
) {
  requireManager(p);
  if (env.DATABASE_PROVIDER !== "postgres") {
    const repo = new CircleRepository(env.DB, p.request_id);
    return repo.write(
      p,
      "site.routing_rules_updated",
      "instance",
      [
        repo.statement(
          "UPDATE routing_rules SET previous_rules=active_rules,active_rules=?,revision=revision+1 WHERE id=1 AND revision=?",
          rules,
          revision,
        ),
        ...repo.guard(),
      ],
      undefined,
      { resource_revision: revision + 1 },
    );
  }
  const raw = await postgres(
    env,
    "routing_rules_update",
    {
      principal: p,
      revision,
      rules,
      now: nowSeconds(),
      event_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    },
    p.request_id,
  );
  const failure = z.object({ error: z.string() }).safeParse(raw);
  if (failure.success) {
    if (failure.data.error === "revision_conflict")
      throw new AppError("revision_conflict", 409, "规则集版本已改变。");
    if (failure.data.error === "forbidden")
      throw new AppError("forbidden", 403, "规则集管理权限已改变。");
  }
  z.object({ ok: z.literal(true) }).parse(raw);
}
