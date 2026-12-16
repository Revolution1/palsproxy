import { activityResultSQL } from "./activity-result.ts";
import type { ActivityFilters } from "@palsproxy/contracts";

/** Shared bound filters; callers still supply their own visibility and cursor guards. */
export function activityConditions(filters: ActivityFilters) {
  const conditions: string[] = [];
  const bindings: string[] = [];
  if (filters.object) {
    conditions.push("substr(action,1,instr(action,'.')-1)=?");
    bindings.push(filters.object);
  }
  if (filters.resource_id) {
    conditions.push("resource_id=?");
    bindings.push(filters.resource_id);
  }
  if (filters.result) {
    conditions.push("(" + activityResultSQL + ")=?");
    bindings.push(filters.result);
  }
  if (filters.from) {
    conditions.push("created_at>=?");
    bindings.push(new Date(filters.from).toISOString());
  }
  if (filters.to) {
    conditions.push("created_at<?");
    bindings.push(new Date(filters.to).toISOString());
  }
  return { conditions, bindings };
}
