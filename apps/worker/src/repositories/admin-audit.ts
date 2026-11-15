import { CircleRepository } from "./circle.ts";
import { activityConditions } from "./activity-filters.ts";
import type { AdminAuditFilters } from "@palsproxy/contracts";
import { requireManager, type Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { activityResultSQL as resultSQL } from "./activity-result.ts";
export class AdminAuditRepository extends CircleRepository {
  async list(p: Principal, cursor: string, filters: AdminAuditFilters) {
    requireManager(p);
    const { conditions, bindings } = activityConditions(filters);
    if (filters.actor_id) {
      conditions.push("actor_id=?");
      bindings.push(filters.actor_id);
    }
    if (filters.result) {
      conditions.push("(" + resultSQL + ")=?");
      bindings.push(filters.result);
    }
    if (cursor) {
      conditions.push(
        "(created_at,id)<(SELECT created_at,id FROM audit_events WHERE id=?)",
      );
      bindings.push(cursor);
    }
    const guard = crypto.randomUUID();
    try {
      const rows = await this.db.batch([
        ...this.principalGuard(p),
        ...(p.kind === "key"
          ? [
              this.statement(
                "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) s WHERE k.token_hash=? AND s.value='site:manage') THEN 1 ELSE 0 END",
                guard,
                p.hash,
              ),
              this.statement(
                "DELETE FROM auth_transaction_guards WHERE id=?",
                guard,
              ),
            ]
          : []),
        this.statement(
          `WITH events AS (SELECT id,actor_id,action,resource_id,created_at,error_code,request_id,task_id,resource_revision,${resultSQL} AS result FROM audit_events ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""} ORDER BY created_at DESC,id DESC LIMIT 51)
    SELECT e.*,m.display_name AS actor_name,NULL AS target FROM events e LEFT JOIN members m ON m.id=e.actor_id ORDER BY e.created_at DESC,e.id DESC`,
          ...bindings,
        ),
      ]);
      return rows.at(-1)!.results;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "没有读取审计的权限。");
      throw error;
    }
  }
}
