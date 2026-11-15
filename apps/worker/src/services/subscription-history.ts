import { subscriptionHistoryStore } from "../repositories/subscription-history-store.ts";
import {
  subscriptionHistorySchema,
  subscriptionHistoryDetailSchema,
  subscriptionHistoryEntrySchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import type { SubscriptionHistoryRow } from "../repositories/subscription-history-row.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { readSubscriptionHistory } from "./subscription-history-snapshot.ts";
import { AppError } from "./errors.ts";
const entry = (row: SubscriptionHistoryRow) =>
  subscriptionHistoryEntrySchema.parse({
    id: row.id,
    subscription_id: row.subscription_id,
    actor_id: row.actor_id,
    action: row.action,
    revision: row.revision,
    created_at: row.created_at,
    node_count: row.node_count,
    restored_from: row.restored_from,
    node_changes: row.node_changes ? JSON.parse(row.node_changes) : null,
  });
export class SubscriptionHistoryService {
  readonly env: Bindings;
  readonly p: Principal;
  readonly subscriptions: SubscriptionService;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.subscriptions = new SubscriptionService(env, p);
  }
  async read(id: string, cursor = "", historyId?: string) {
    if (
      cursor &&
      (!/^[1-9][0-9]*$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))
    )
      throw new AppError("invalid_input", 400, "历史游标无效。");
    const current = await this.subscriptions.get(id);
    const repo = subscriptionHistoryStore(this.env, this.p);
    const { rows, configurationRevision } = await repo.read(
      this.p,
      id,
      current.revision,
      cursor,
      historyId,
    );
    if (historyId) {
      const row = rows[0];
      if (!row) throw new AppError("not_found", 404, "更新记录不存在。");
      const input = await readSubscriptionHistory(this.env, row);
      await repo.assertCurrent(this.p, id, current.revision);
      return {
        detail: subscriptionHistoryDetailSchema.parse({ ...entry(row), input }),
      };
    }
    return {
      list: subscriptionHistorySchema.parse({
        items: rows.slice(0, 50).map(entry),
        next_cursor: rows.length > 50 ? String(rows[49].revision) : null,
        current_revision: current.revision,
        current_configuration_revision: configurationRevision,
      }),
    };
  }
}
