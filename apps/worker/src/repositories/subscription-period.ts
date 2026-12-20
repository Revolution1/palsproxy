import { z } from "@palsproxy/contracts";
import { advance, policy } from "../domain/subscription-quota.ts";
import type { Bindings } from "../types.ts";

const rows = z.array(z.object({ id: z.string(), quota_policy: z.string() }));
export async function refreshPeriods(env: Bindings, id?: string) {
  const pg = env.DATABASE_PROVIDER === "postgres";
  const invoke = async (input: Record<string, unknown>) =>
    env.PG_IDENTITY_RPC
      ? env.PG_IDENTITY_RPC.call("subscription_period", input, rows)
      : env.PG!.transaction(async (tx) =>
          rows.parse(
            (
              await tx.first<{ result: unknown }>(
                "SELECT subscription_period_v1($1::jsonb) AS result",
                [JSON.stringify(input)],
              )
            )?.result,
          ),
        );
  const now = Math.floor(Date.now() / 1000);
  const due = pg
    ? await invoke({ id })
    : rows.parse(
        (
          await env
            .DB!.prepare(
              `SELECT id,quota_policy FROM subscriptions WHERE json_extract(quota_policy,'$.due') IS NOT NULL
     AND json_extract(quota_policy,'$.due')<=? ${id ? "AND id=?" : ""} ORDER BY json_extract(quota_policy,'$.due') LIMIT 64`,
            )
            .bind(now, ...(id ? [id] : []))
            .all()
        ).results,
      );
  if (!due.length) return;
  const changes = due.map((row) => ({
    id: row.id,
    previous: row.quota_policy,
    next: JSON.stringify(advance(policy(row), now)),
  }));
  if (pg) await invoke({ changes });
  else
    await env
      .DB!.prepare(
        `UPDATE subscriptions SET quota_policy=j.value->>'next' FROM json_each(?) j
      WHERE subscriptions.id=j.value->>'id' AND quota_policy=j.value->>'previous' AND quota_policy->>'due'<=?`,
      )
      .bind(JSON.stringify(changes), now)
      .run();
}
