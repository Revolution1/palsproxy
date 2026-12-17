import {
  adminAuditFiltersSchema,
  adminAuditSchema,
  activityIdSchema,
  validationIssues,
} from "@palsproxy/contracts";
import {
  adminAuditStore,
  type AdminAuditStore,
} from "../repositories/audit.ts";
import type { Bindings } from "../types.ts";
import { requireManager, type Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
export class AdminAuditService {
  private repo: AdminAuditStore;
  private p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo = adminAuditStore(env);
    this.p = p;
  }
  async list(query: Record<string, string | undefined>) {
    requireManager(this.p);
    const { cursor = "", ...raw } = query;
    const parsed = adminAuditFiltersSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "invalid_input",
        400,
        "审计筛选无效。",
        false,
        validationIssues(parsed.error.issues),
      );
    if (cursor && !activityIdSchema.safeParse(cursor).success)
      throw new AppError("invalid_input", 400, "分页标识无效。");
    const rows = await this.repo.list(this.p, cursor, parsed.data);
    return adminAuditSchema.parse({
      items: rows.slice(0, 50),
      next_cursor: rows.length > 50 ? (rows[49] as { id: string }).id : null,
    });
  }
}
