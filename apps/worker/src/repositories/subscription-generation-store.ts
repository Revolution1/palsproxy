import type { Bindings } from "../types.ts";
import { SubscriptionGenerationRepository } from "./subscription-generations.ts";
import { PgSubscriptionGeneration } from "./postgres/subscription-generations.ts";
export type SubscriptionGenerationStore = Pick<
  SubscriptionGenerationRepository,
  | "read"
  | "initialize"
  | "claim"
  | "discard"
  | "current"
  | "snapshot"
  | "finish"
>;
export function subscriptionGenerationStore(
  env: Bindings,
): SubscriptionGenerationStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionGeneration(env)
    : new SubscriptionGenerationRepository(env.DB);
}
