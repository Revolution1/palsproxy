import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { SubscriptionRepository } from "./subscriptions.ts";

export class SubscriptionFailureRepository extends SubscriptionRepository {
  private guards(
    p: Principal,
    id: string,
    scope: "subscriptions:read" | "subscriptions:write",
  ) {
    const guard = crypto.randomUUID();
    return [
      ...this.principalGuard(p),
      ...this.keyGuard(p, scope, id),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM subscriptions WHERE id=? AND owner_id=?) THEN 1 ELSE 0 END",
        guard,
        id,
        p.id,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async record(
    p: Principal,
    id: string,
    action: "update" | "restore",
    code: string,
  ) {
    await this.db.batch([
      ...this.guards(p, id, "subscriptions:write"),
      this.statement(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,request_id) VALUES(?,?,?,?,?,?,?)",
        crypto.randomUUID(),
        p.id,
        `subscription.${action}_failed`,
        id,
        new Date().toISOString(),
        code,
        p.request_id ?? null,
      ),
    ]);
  }
  async list(p: Principal, id: string, cursor: string) {
    try {
      const result = await this.db.batch([
        ...this.guards(p, id, "subscriptions:read"),
        this.statement(
          `SELECT id,actor_id,action,created_at,error_code FROM audit_events WHERE resource_id=? AND actor_id=? AND action IN ('subscription.update_failed','subscription.restore_failed') AND (?='' OR (created_at,id)<(SELECT created_at,id FROM audit_events WHERE id=? AND resource_id=? AND actor_id=?)) ORDER BY created_at DESC,id DESC LIMIT 51`,
          id,
          p.id,
          cursor,
          cursor,
          id,
          p.id,
        ),
      ]);
      return result.at(-1)!.results;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "订阅不存在或不可访问。");
      throw error;
    }
  }
}
