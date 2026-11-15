import type { SubscriptionChecks } from "./subscription-checks.ts";

import { SubscriptionRepository } from "./subscriptions.ts";
import type { SubscriptionHistoryRow } from "./subscription-history-row.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class SubscriptionHistoryRepository extends SubscriptionRepository {
  readGuards(p: Principal, id: string, revision: number) {
    return [
      ...this.principalGuard(p),
      ...this.keyGuard(p, "subscriptions:read", id),
      ...this.subscriptionGuard(p.id, id, revision),
    ];
  }
  async assertCurrent(
    p: Principal,
    id: string,
    revision: number,
    checks?: SubscriptionChecks,
    writing = false,
  ) {
    try {
      await this.db.batch([
        ...this.readGuards(p, id, revision),
        ...this.validationGuards(p, checks),
        ...(writing ? this.keyGuard(p, "subscriptions:write", id) : []),
      ]);
    } catch (error) {
      this.rethrow(error);
    }
  }
  async read(
    p: Principal,
    id: string,
    revision: number,
    cursor: string,
    historyId?: string,
  ) {
    try {
      const results = await this.db.batch([
        ...this.readGuards(p, id, revision),
        this.statement(
          `SELECT * FROM subscription_history WHERE subscription_id=? AND owner_id=? ${historyId ? "AND id=?" : "AND revision<?"} ORDER BY revision DESC LIMIT 51`,
          id,
          p.id,
          historyId ?? (cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER),
        ),
        this.statement(
          "SELECT MAX(revision) AS revision FROM subscription_history WHERE subscription_id=? AND owner_id=?",
          id,
          p.id,
        ),
      ]);
      return {
        rows: results.at(-2)!.results as SubscriptionHistoryRow[],
        configurationRevision: (
          results.at(-1)!.results[0] as { revision: number | null }
        ).revision,
      };
    } catch (error) {
      return this.rethrow(error);
    }
  }
  private rethrow(error: unknown): never {
    if (String(error).includes("CHECK constraint failed"))
      throw new AppError(
        "revision_conflict",
        409,
        "订阅或权限已改变，请重新读取。",
      );
    throw error;
  }
}
