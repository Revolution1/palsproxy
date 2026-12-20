import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AppError } from "../services/errors.ts";
import type {
  Principal,
  SubscriptionPrincipal,
} from "../services/principal.ts";
import { agentMachineIdentitySQL } from "./agent-access.ts";
import { limbSum } from "./machine-usage.ts";
import { CircleRepository } from "./circle.ts";

// Kept in the guarded query so historical SQLite table rebuilds can run
// without a dependent cross-table view. Mirror the PostgreSQL access view.
export const authorizedAccessSQL = `SELECT a.*,n.machine_id FROM subscription_node_access a JOIN subscriptions sub ON sub.id=a.subscription_id AND sub.owner_id=a.member_id
 JOIN members u ON u.id=a.member_id AND u.status='active'
 JOIN node_instances n ON n.id=a.node_id
 JOIN source_managed_nodes b ON b.node_id=n.id AND b.source_id=a.source_id
 JOIN sources s ON s.id=b.source_id JOIN members owner ON owner.id=s.owner_id
 JOIN machines m ON m.id=n.machine_id AND m.owner_id=s.owner_id
 WHERE a.retired=0 AND a.enabled=1 AND sub.quota_blocked=0 AND coalesce(sub.quota_policy->>'expires_at',253402300800)>unixepoch() AND sub.status='active' AND sub.sealed_token<>'' AND n.archived_at IS NULL AND n.paused=0
 AND s.kind='managed' AND s.status='active' AND s.distribution_paused=0 AND s.deleted_at IS NULL AND owner.status='active'
 AND (u.id=s.owner_id OR (u.id NOT IN (SELECT value FROM json_each(s.sharing,'$.excluded_member_ids'))
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(
 SELECT 1 FROM json_each(s.sharing,'$.groups') sg JOIN member_groups g ON g.created_by=s.owner_id AND g.id=json_extract(sg.value,'$.id')
 JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=u.id AND g.status='active')))))`;

const access = z.object({
  node_id: z.uuid(),
  member_id: z.uuid(),
  access_id: z.uuid(),
  meter_revision:z.number().int().nullish(),
  boundary:z.number().int().nullable(),
  generation: z.number().int().nonnegative(),
  slot: z.number().int().nonnegative(),
  desired_revision: z.number().int().nonnegative(),
});
export type NodeAccess = z.infer<typeof access>;
const usage = z.object({
  node_id: z.uuid(),
  subscription_id: z.uuid(),
  member_id: z.uuid(),
  node_name: z.string().nullable(),
  core_state: z.string().nullable(),
  desired_revision: z.number().int(),
  current: z.number().int(),
  eligible: z.number().int(),
  enabled: z.number().int(),
  changed_revision: z.number().int(),
  applied_revision: z.number().int().nullable(),
  last_received_at: z.string().nullable(),
  charged_up:z.string(), charged_down:z.string(),
  day_up: z.string(),
  day_down: z.string(),
  month_up: z.string(),
  month_down: z.string(),
  sampled_at: z.string().nullable(),
  up: z.string(),
  down: z.string(),
  display: z.string().nullable(),
  name: z.string().nullable(),
});
export type AccessUsage = z.infer<typeof usage>;

async function pgRead<T>(
  env: Bindings,
  input: Record<string, unknown>,
  schema: z.ZodType<T>,
) {
  let result: unknown;
  if (env.PG_IDENTITY_RPC)
    result = await env.PG_IDENTITY_RPC.call(
      "subscription_access_read",
      input,
      z.unknown(),
    );
  else if (env.PG)
    result = await env.PG.transaction(
      async (tx) =>
        (
          await tx.first<{ result: unknown }>(
            "SELECT subscription_access_read_v1($1::jsonb) AS result",
            [JSON.stringify(input)],
          )
        )?.result,
    );
  else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
  const error = z
    .object({ error: z.enum(["forbidden", "authentication_required"]) })
    .safeParse(result);
  if (error.success)
    throw new AppError(
      error.data.error,
      error.data.error === "forbidden" ? 403 : 401,
      "访问授权已失效。",
    );
  const parsed = z.object({ data: schema }).safeParse(result);
  if (!parsed.success)
    throw new AppError(
      "database_operation_failed",
      503,
      "无法读取订阅访问状态。",
    );
  return parsed.data.data;
}

// Internal roster only. Do not expose access IDs, raw ownership, or credentials
// in either public statistics or user-facing errors.
export async function readAccess(
  env: Bindings,
  actor: { machineHash: string } | SubscriptionPrincipal,
) {
  const machine = "machineHash" in actor;
  const schema = z.array(access);
  if (env.DATABASE_PROVIDER === "postgres")
    return pgRead(
      env,
      machine
        ? { machine_hash: actor.machineHash }
        : {
            token_hash: actor.hash,
            subscription: actor.subscription_id,
            revision: actor.subscription_revision,
          },
      schema,
    );
  const where = machine
    ? `a.machine_id=(${agentMachineIdentitySQL})`
    : `a.subscription_id=? AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=a.subscription_id AND s.revision=? AND
      ((s.token_hash=? AND s.default_link_status='active') OR EXISTS(SELECT 1 FROM subscription_links l WHERE l.subscription_id=s.id AND l.token_hash=? AND l.status='active')))`;
  const result = await env
    .DB!.prepare(
      `SELECT a.node_id,a.member_id,a.access_id,a.generation,a.slot,m.desired_revision,(SELECT quota_policy->>'end' FROM subscriptions WHERE id=a.subscription_id) AS boundary,(SELECT MAX(revision) FROM machine_charge_history WHERE machine_id=m.id) AS meter_revision
    FROM (${authorizedAccessSQL}) a JOIN machines m ON m.id=a.machine_id
    WHERE ${where} ORDER BY a.node_id,a.slot`,
    )
    .bind(
      ...(machine
        ? [actor.machineHash]
        : [
            actor.subscription_id,
            actor.subscription_revision,
            actor.hash,
            actor.hash,
          ]),
    )
    .all();
  return schema.parse(result.results);
}

class AccessUsageReader extends CircleRepository {
  async read(
    p: Principal,
    subscription: string | null,
    machine: string | null,
  ) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT a.node_id,a.subscription_id,a.member_id,MAX(1-a.retired) AS current,MAX((1-a.retired)*a.enabled) AS enabled,
       MAX(a.changed_revision) AS changed_revision,json_extract(m.heartbeat,'$.applied_revision') AS applied_revision,
       m.last_received_at,m.desired_revision,json_extract(m.heartbeat,'$.core_state') AS core_state,
       MAX(x.access_id IS NOT NULL) AS eligible,
       CASE WHEN m.owner_id=? OR MAX(x.access_id IS NOT NULL) THEN n.name END AS node_name,MAX(c.sampled_at) AS sampled_at,u.display_name AS display,
       CASE WHEN a.member_id=? THEN s.name END AS name,
       ${limbSum("day_up", "CASE WHEN substr(c.received_at,1,10)=date('now') THEN c.day_up ELSE 0 END")},
       ${limbSum("day_down", "CASE WHEN substr(c.received_at,1,10)=date('now') THEN c.day_down ELSE 0 END")},
       ${limbSum("month_up", "CASE WHEN substr(c.received_at,1,7)=strftime('%Y-%m','now') THEN c.month_up ELSE 0 END")},
       ${limbSum("month_down", "CASE WHEN substr(c.received_at,1,7)=strftime('%Y-%m','now') THEN c.month_down ELSE 0 END")},
       ${limbSum("charged_up","c.upload_bytes*c.factor")},${limbSum("charged_down","c.download_bytes*c.factor")},
       ${limbSum("up", "c.upload_bytes")},${limbSum("down", "c.download_bytes")}
       FROM subscription_node_access a JOIN node_instances n ON n.id=a.node_id JOIN machine_runtime m ON m.id=n.machine_id
       JOIN members u ON u.id=a.member_id LEFT JOIN subscriptions s ON s.id=a.subscription_id
       LEFT JOIN (${authorizedAccessSQL}) x ON x.access_id=a.access_id
       LEFT JOIN subscription_access_counters c ON c.access_id=a.access_id
       WHERE ${subscription !== null ? "a.subscription_id=? AND a.member_id=? AND s.owner_id=a.member_id" : "n.machine_id=? AND m.owner_id=?"}
       GROUP BY a.node_id,a.subscription_id,a.member_id ORDER BY a.node_id,a.subscription_id`,
        p.id,
        p.id,
        subscription ?? machine,
        p.id,
      ),
    ]);
    return z.array(usage).parse(
      result.at(-1)!.results.map((row) => {
        const r = row as Record<string, string>;
        const sum = (key: string) =>
          String(
            BigInt(r[key + "_high"] ?? 0) * 4294967296n +
              BigInt(r[key + "_low"] ?? 0),
          );
        return {
          ...r,
          day_up: sum("day_up"),
          day_down: sum("day_down"),
          month_up: sum("month_up"),
          month_down: sum("month_down"),
          charged_up:sum("charged_up"),charged_down:sum("charged_down"),
          up: sum("up"),
          down: sum("down"),
        };
      }),
    );
  }
}

export function readAccessUsage(
  env: Bindings,
  p: Principal,
  subscription: string | null,
  machine: string | null,
) {
  if (env.DATABASE_PROVIDER === "postgres")
    return pgRead(env, { principal: p, subscription, machine }, z.array(usage));
  return new AccessUsageReader(env.DB).read(p, subscription, machine);
}
