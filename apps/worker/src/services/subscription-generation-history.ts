import { subscriptionGenerationsSchema } from "@palsproxy/contracts";
import { subscriptionGenerationStore } from "../repositories/subscription-generation-store.ts";
import { SubscriptionService } from "./subscriptions.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { nowSeconds } from "./auth.ts";
import { AppError } from "./errors.ts";
export class SubscriptionGenerationHistory {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async list(id: string, cursor = "") {
    if (
      cursor &&
      (!/^[1-9][0-9]*$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))
    )
      throw new AppError("invalid_input", 400, "生成记录游标无效。");
    const saved = await new SubscriptionService(this.env, this.p).get(id);
    let result;
    try {
      result = await subscriptionGenerationStore(this.env).read(
        this.p,
        id,
        saved.revision,
        cursor,
      );
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "订阅或权限已改变。");
      throw error;
    }
    const { state, items } = result;
    return subscriptionGenerationsSchema.parse({
      status:
        saved.status === "paused"
          ? "paused"
          : !state || state.checked_revision !== saved.revision
            ? "pending"
            : state.status,
      in_progress:
        saved.status === "active" &&
        Boolean(
          state &&
          state.lease_revision === saved.revision &&
          state.lease_until > nowSeconds(),
        ),
      queued:
        saved.status === "active" &&
        Boolean(
          state?.requested_at && state.requested_revision === saved.revision,
        ),
      revision: saved.revision,
      checked_at: state?.checked_at ?? null,
      last_success_at: state?.last_success_at ?? null,
      items: items.slice(0, 50).map((row) => ({
        ...row,
        node_changes: row.node_changes
          ? JSON.parse(String(row.node_changes))
          : null,
      })),
      next_cursor: items.length > 50 ? String(items[49].sequence) : null,
    });
  }
}
