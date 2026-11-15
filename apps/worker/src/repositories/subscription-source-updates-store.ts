import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { SubscriptionSourceUpdatesRepository } from "./subscription-source-updates.ts";
import { PgSubscriptionSourceUpdates } from "./postgres/subscription-source-updates.ts";
export type SubscriptionSourceUpdatesStore = Pick<
  SubscriptionSourceUpdatesRepository,
  "listUpdates"
>;
export function subscriptionSourceUpdatesStore(
  env: Bindings,
  p: Principal,
): SubscriptionSourceUpdatesStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionSourceUpdates(env, p)
    : new SubscriptionSourceUpdatesRepository(env.DB);
}
