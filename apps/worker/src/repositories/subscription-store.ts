import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { SubscriptionRepository } from "./subscriptions.ts";
import { PgSubscriptions } from "./postgres/subscriptions.ts";
export type SubscriptionStore = Pick<
  SubscriptionRepository,
  | "readOwned"
  | "getOwned"
  | "listFiltered"
  | "latestHistory"
  | "create"
  | "adjust"
  | "update"
  | "applicationTargets"
  | "applyRecipe"
  | "remove"
  | "setStatus"
  | "rotate"
  | "assertLink"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export function subscriptionStore(
  env: Bindings,
  p: Principal,
): SubscriptionStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptions(env, p)
    : new SubscriptionRepository(env.DB);
}
