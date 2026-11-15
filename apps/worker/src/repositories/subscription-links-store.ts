import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { SubscriptionLinksRepository } from "./subscription-links.ts";
import { PgSubscriptionLinks } from "./postgres/subscription-links.ts";
export type SubscriptionLinksStore = Pick<
  SubscriptionLinksRepository,
  | "getLink"
  | "readLinks"
  | "verifySecret"
  | "createLink"
  | "renameLink"
  | "setLinkStatus"
  | "rotateLink"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export function subscriptionLinksStore(
  env: Bindings,
  p: Principal,
): SubscriptionLinksStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionLinks(env, p)
    : new SubscriptionLinksRepository(env.DB);
}
