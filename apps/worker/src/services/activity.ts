import {
  activityFiltersSchema,
  activityIdSchema,
  activitySchema,
  validationIssues,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import { activityStore, type ActivityStore } from "../repositories/audit.ts";

export class ActivityService {
  private repo: ActivityStore;
  private principal: Principal;
  constructor(env: Bindings, principal: Principal) {
    this.repo = activityStore(env);
    this.principal = principal;
  }
  async list(query: Record<string, string | undefined>) {
    const { cursor = "", ...raw } = query;
    const filters = activityFiltersSchema.safeParse(raw);
    if (!filters.success)
      throw new AppError(
        "invalid_input",
        400,
        "活动筛选无效。",
        false,
        validationIssues(filters.error.issues),
      );
    if (cursor && !activityIdSchema.safeParse(cursor).success)
      throw new AppError("invalid_input", 400, "活动分页标识无效。");
    const rows = await this.repo.list(this.principal, cursor, filters.data);
    return activitySchema.parse({
      items: rows
        .slice(0, 50)
        .map(
          ({
            target_kind,
            target_id,
            target_name,
            target_parent_id,
            target_version,
            ...row
          }) => ({
            ...row,
            target: target_kind
              ? {
                  kind: target_kind,
                  id: target_id,
                  name: target_name,
                  parent_id: target_parent_id,
                  version: target_version,
                }
              : null,
          }),
        ),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    });
  }
}
