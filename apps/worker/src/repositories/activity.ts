import { activityResultSQL } from "./activity-result.ts";
import { activityConditions } from "./activity-filters.ts";
import { activityTargets } from "./activity-targets.ts";
import type { ActivityFilters } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class ActivityRepository extends CircleRepository {
  async list(p: Principal, cursor: string, filters: ActivityFilters) {
    const conditions = ["actor_id=?"];
    const bindings: (string | number)[] = [p.id];
    if (cursor) {
      conditions.push(
        "(created_at,id)<(SELECT created_at,id FROM audit_events WHERE id=? AND actor_id=?)",
      );
      bindings.push(cursor, p.id);
    }
    const filtered = activityConditions(filters);
    conditions.push(...filtered.conditions);
    bindings.push(...filtered.bindings);
    const targets = activityTargets(p);
    const results = await this.db
      .batch([
        ...this.principalGuard(p),
        this.statement(
          `WITH viewer AS (SELECT ? AS id,? AS hash,? AS role),
           events AS (SELECT id,action,resource_id,created_at,error_code FROM audit_events WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC,id DESC LIMIT 51),
           resource_targets AS MATERIALIZED (${targets.resources}),
           content_targets AS MATERIALIZED (${targets.content}),
           account_targets AS MATERIALIZED (${targets.account}),
           targets AS (SELECT * FROM resource_targets UNION ALL SELECT * FROM content_targets UNION ALL SELECT * FROM account_targets)
           SELECT e.id,e.action,e.resource_id,e.created_at,${activityResultSQL} AS result,COALESCE(e.error_code,j.error_code) AS error_code,t.kind AS target_kind,t.id AS target_id,t.name AS target_name,t.parent_id AS target_parent_id,t.version AS target_version FROM events e LEFT JOIN targets t ON t.event_id=e.id LEFT JOIN source_sync_jobs j ON j.id=e.id AND j.source_id=e.resource_id AND t.kind='source' ORDER BY e.created_at DESC,e.id DESC`,
          p.id,
          p.hash,
          p.role,
          ...bindings,
          ...targets.args,
        ),
      ])
      .catch((error: unknown) => {
        if (String(error).includes("CHECK constraint failed"))
          throw new AppError("forbidden", 403, "没有读取活动的权限。");
        throw error;
      });
    return results.at(-1)!.results as {
      id: string;
      action: string;
      result: string;
      error_code: string | null;
      resource_id: string;
      created_at: string;
      target_kind: string | null;
      target_id: string | null;
      target_name: string | null;
      target_parent_id: string | null;
      target_version: number | null;
    }[];
  }
}
