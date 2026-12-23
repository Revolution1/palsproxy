import { CircleRepository } from "./circle.ts";
import { activityConditions } from "./activity-filters.ts";
import type { AdminAuditFilters } from "@palsproxy/contracts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { activityResultSQL as resultSQL } from "./activity-result.ts";
export class AdminAuditRepository extends CircleRepository {
  async list(
    p: Principal,
    cursor: string,
    filters: AdminAuditFilters,
  ): Promise<unknown[]> {
    requireManager(p);
    const { conditions, bindings } = activityConditions(filters);
    if (filters.actor_id) {
      conditions.push("actor_id=?");
      bindings.push(filters.actor_id);
    }
    if (cursor) {
      conditions.push(
        "(created_at,id)<(SELECT created_at,id FROM audit_events WHERE id=?)",
      );
      bindings.push(cursor);
    }
    try {
      const rows = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `WITH events AS (SELECT id,actor_id,action,resource_id,created_at,egress_change,error_code,request_id,task_id,resource_revision,${resultSQL} AS result FROM audit_events ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""} ORDER BY created_at DESC,id DESC LIMIT 51)
    SELECT e.*,m.display_name AS actor_name,NULL AS target FROM events e LEFT JOIN members m ON m.id=e.actor_id ORDER BY e.created_at DESC,e.id DESC`,
          ...bindings,
        ),
      ]);
      return (rows.at(-1)!.results as Record<string, unknown>[]).map((row) => ({
        ...row,
        egress_change:
          typeof row.egress_change === "string"
            ? JSON.parse(row.egress_change)
            : null,
      }));
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "没有读取审计的权限。");
      throw error;
    }
  }
}
