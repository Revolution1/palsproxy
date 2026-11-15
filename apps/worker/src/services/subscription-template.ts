import type { Bindings } from "../types.ts";
import type {
  SubscriptionPrincipal,
  GenerationPrincipal,
} from "./principal.ts";
import { type SubscriptionRow } from "../repositories/subscriptions.ts";
import { subscriptionDeliveryStore } from "../repositories/subscription-delivery.ts";
import { recipeBundleSchema } from "@palsproxy/contracts";
import { unseal } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";
/** Download identity can read only its own pinned template, never arbitrary recipe code. */
export async function readSubscriptionTemplate(
  env: Bindings,
  p: SubscriptionPrincipal | GenerationPrincipal,
  row: SubscriptionRow,
  kind: "template" | "script" = "template",
) {
  const recipeId =
    row[(kind + "_recipe_id") as "template_recipe_id" | "script_recipe_id"];
  const version =
    row[(kind + "_version") as "template_version" | "script_version"];
  if (!recipeId) return undefined;
  let stored;
  try {
    stored = await subscriptionDeliveryStore(env).template(
      p,
      kind,
      recipeId,
      version!,
    );
  } catch {
    throw new AppError("subscription_render_failed", 409, "订阅模板不可用。");
  }
  if (!stored)
    throw new AppError("subscription_render_failed", 409, "订阅模板不可用。");
  const bundle = recipeBundleSchema.parse(
    JSON.parse(
      await unseal(
        env.DATA_ENCRYPTION_KEY,
        stored.content_ciphertext,
        JSON.stringify(["recipe", p.id, recipeId, version]),
      ),
    ),
  );
  return bundle.payload;
}
