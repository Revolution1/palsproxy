import { z, subscriptionSourceUpdatesSchema } from "@palsproxy/contracts";
import { SubscriptionService } from "./subscriptions.ts";
import { subscriptionSourceUpdatesStore } from "../repositories/subscription-source-updates-store.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";

const nodesSchema = z.array(z.object({ id: z.uuid(), name: z.string() }));
function changes(before: string | null, after: string | null) {
  if (before === null || after === null) return null;
  const a = nodesSchema.parse(JSON.parse(before)),
    b = nodesSchema.parse(JSON.parse(after));
  const old = new Map(a.map((n) => [n.id, n.name])),
    current = new Map(b.map((n) => [n.id, n.name]));
  return {
    before: a.length,
    after: b.length,
    added: b.filter((n) => !old.has(n.id)).length,
    removed: a.filter((n) => !current.has(n.id)).length,
    renamed: b.filter((n) => old.has(n.id) && old.get(n.id) !== n.name).length,
  };
}
export class SubscriptionSourceUpdatesService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async list(id: string, cursor = "") {
    const subscriptions = new SubscriptionService(this.env, this.p);
    subscriptions.scope("sources:read");
    const current = await subscriptions.get(id);
    let time = 0,
      key = 0;
    if (cursor) {
      try {
        if (!/^[A-Za-z0-9_-]{1,240}$/.test(cursor)) throw Error();
        [time, key] = z
          .tuple([z.number().int().positive(), z.number().int().positive()])
          .parse(
            JSON.parse(atob(cursor.replaceAll("-", "+").replaceAll("_", "/"))),
          );
      } catch {
        throw new AppError("invalid_input", 400, "同步记录游标无效。");
      }
    }
    const rows = await subscriptionSourceUpdatesStore(
      this.env,
      this.p,
    ).listUpdates(this.p, id, current.revision, time, key);
    const items = rows.slice(0, 50).map((row) => ({
      id: row.id,
      source_id: row.source_id,
      source_name: row.source_name,
      trigger: row.refresh_generation === null ? "manual" : "scheduled",
      state: row.state,
      created_at: new Date(row.finished_at * 1000).toISOString(),
      error_code: row.error_code,
      changes:
        row.state === "succeeded"
          ? changes(row.before_nodes, row.after_nodes)
          : null,
    }));
    const last = rows[49];
    return subscriptionSourceUpdatesSchema.parse({
      items,
      next_cursor:
        rows.length > 50
          ? btoa(JSON.stringify([last.finished_at, last.sequence]))
              .replaceAll("+", "-")
              .replaceAll("/", "_")
              .replaceAll("=", "")
          : null,
    });
  }
}
