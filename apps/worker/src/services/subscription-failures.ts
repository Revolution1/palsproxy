import {
  subscriptionFailuresSchema,
  subscriptionFailureCodeSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import { subscriptionFailureStore } from "../repositories/subscription-history-store.ts";

/** Only known, definite business failures are recorded. Unknown outcomes must not appear as failures. */
export async function recordSubscriptionFailure(
  env: Bindings,
  p: Principal,
  id: string,
  action: "update" | "restore",
  error: unknown,
) {
  if (!(error instanceof AppError)) return;
  const code = subscriptionFailureCodeSchema.safeParse(
    error.code === "not_found" ? "dependency_unavailable" : error.code,
  );
  if (!code.success) return;
  try {
    await subscriptionFailureStore(env, p).record(p, id, action, code.data);
  } catch {
    // Never mask the original failure when storage or the authorizing credential has become unavailable.
    // A missing record is not evidence that the operation succeeded.
  }
}
export class SubscriptionFailureService {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async list(id: string, cursor = "") {
    if (cursor && !z.uuid().safeParse(cursor).success)
      throw new AppError("invalid_input", 400, "更新记录游标无效。");
    const rows = await subscriptionFailureStore(this.env, this.p).list(
      this.p,
      id,
      cursor,
    );
    const items = subscriptionFailuresSchema.shape.items.parse(
      rows.slice(0, 50),
    );
    return subscriptionFailuresSchema.parse({
      items,
      next_cursor: rows.length > 50 ? items[49].id : null,
    });
  }
}
