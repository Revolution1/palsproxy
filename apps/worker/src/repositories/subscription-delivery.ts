import type { Bindings } from "../types.ts";
import type {
  SubscriptionPrincipal,
  GenerationPrincipal,
} from "../services/principal.ts";
import { SubscriptionRepository } from "./subscriptions.ts";
import { PgSubscriptionDelivery } from "./postgres/subscription-delivery.ts";
export class SubscriptionDeliveryRepository extends SubscriptionRepository {
  async template(
    p: SubscriptionPrincipal | GenerationPrincipal,
    kind: "template" | "script",
    recipeId: string,
    version: number,
  ) {
    const results = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT v.content_ciphertext FROM subscriptions s JOIN recipes r ON r.id=s.${kind}_recipe_id AND r.owner_id=s.owner_id JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=s.${kind}_version WHERE s.id=? AND s.owner_id=? AND s.revision=? AND s.${kind}_recipe_id=? AND s.${kind}_version=?`,
        p.subscription_id,
        p.id,
        p.subscription_revision,
        recipeId,
        version,
      ),
    ]);
    return (
      (results.at(-1)!.results[0] as
        { content_ciphertext: string } | undefined) ?? null
    );
  }
}
export type SubscriptionDeliveryStore = Pick<
  SubscriptionDeliveryRepository,
  "resolve" | "template" | "limit"
>;
export function subscriptionDeliveryStore(
  env: Bindings,
): SubscriptionDeliveryStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSubscriptionDelivery(env)
    : new SubscriptionDeliveryRepository(env.DB);
}
