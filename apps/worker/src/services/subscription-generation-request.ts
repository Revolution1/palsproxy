import { SubscriptionService } from "./subscriptions.ts";
import { subscriptionGenerationRequestStore } from "../repositories/subscription-generation-request-store.ts";
import { subscriptionGenerationRequestSchema } from "@palsproxy/contracts";
import { idempotent } from "./idempotency.ts";
import { nowSeconds } from "./auth.ts";
import { digest } from "./setup.ts";
import { AppError } from "./errors.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
export class SubscriptionGenerationRequest {
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async request(id: string, revision: number, key?: string) {
    const repo = subscriptionGenerationRequestStore(this.env, this.p);
    const subscriptions = new SubscriptionService(this.env, this.p);
    subscriptions.scope("subscriptions:write");
    return idempotent(
      this.env,
      repo,
      this.p,
      "POST /subscriptions/" + id + "/generation-requests",
      key,
      { revision },
      async (prepare) => {
        const saved = await subscriptions.owned(id);
        if (saved.revision !== revision || saved.status !== "active")
          throw new AppError(
            "revision_conflict",
            409,
            "订阅已变化或暂停，请刷新后检查。",
          );
        await repo.limit(
          await digest("generation-request:" + this.p.id),
          nowSeconds(),
          60,
          3,
        );
        const response = subscriptionGenerationRequestSchema.parse({
          accepted: true,
          request_id: crypto.randomUUID(),
          requested_at: new Date().toISOString(),
          revision,
        });
        await prepare(response, "subscription_generation", id);
        await repo.request(
          this.p,
          id,
          revision,
          response.requested_at,
          response.request_id!,
        );
        return response;
      },
    );
  }
}
