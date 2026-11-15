import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { SubscriptionHistoryRepository } from "./subscription-history.ts";
import { SubscriptionFailureRepository } from "./subscription-failures.ts";
import { PgSubscriptionHistory } from "./postgres/subscription-history.ts";
export type SubscriptionHistoryStore = Pick<
  SubscriptionHistoryRepository,
  "read" | "assertCurrent"
>;
export type SubscriptionFailureStore = Pick<
  SubscriptionFailureRepository,
  "list" | "record"
>;
export function subscriptionHistoryStore(
  env: Bindings,
  p: Principal,
): SubscriptionHistoryStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionHistory(env, p)
    : new SubscriptionHistoryRepository(env.DB);
}
export function subscriptionFailureStore(
  env: Bindings,
  p: Principal,
): SubscriptionFailureStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionHistory(env, p)
    : new SubscriptionFailureRepository(env.DB);
}
