import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { SubscriptionGenerationRepository } from "./subscription-generations.ts";
import { PgSubscriptionGenerationRequest } from "./postgres/subscription-generation-request.ts";
export type SubscriptionGenerationRequestStore = Pick<
  SubscriptionGenerationRepository,
  "request" | "receipt" | "readReceipt" | "cleanReceipts" | "limit"
>;
export function subscriptionGenerationRequestStore(
  env: Bindings,
  p: Principal,
): SubscriptionGenerationRequestStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionGenerationRequest(env, p)
    : new SubscriptionGenerationRepository(env.DB);
}
