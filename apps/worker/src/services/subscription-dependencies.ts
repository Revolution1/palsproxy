import type { SubscriptionInput, z, subscriptionDependencyIssueSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import { SubscriptionOutput } from "./subscription-output.ts";
import { RecipeService } from "./recipes.ts";

/** Diagnose references already present in the caller's own snapshot, never resource metadata.
 * This does not authorize restoration or run scripts; the full validator still owns those gates.
 */
export async function diagnoseSubscriptionDependencies(env: Bindings, p: Principal, input: SubscriptionInput) {
  const issues: z.infer<typeof subscriptionDependencyIssueSchema>[] = [];
  const output = new SubscriptionOutput(env, p);
  for (const source of input.inputs) {
    try {
      // Optional sources also have to be usable when saving/restoring a configuration.
      await output.prepare([{ ...source, required: true }]);
    } catch (error) {
      if (!(error instanceof AppError) || !["subscription_required_source", "subscription_empty"].includes(error.code)) throw error;
      issues.push({ kind: "source", id: source.source_id, version: null });
    }
  }
  const recipes = new RecipeService(env, p);
  for (const kind of ["template", "script"] as const) {
    const binding = input[kind];
    if (!binding) continue;
    try {
      const asset = await recipes.read(binding.recipe_id, binding.version);
      // Legacy template bindings may refer to scripts; match SubscriptionService.validate.
      if (kind === "script" && asset.kind !== "script") issues.push({ kind, id: binding.recipe_id, version: binding.version });
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "not_found") throw error;
      issues.push({ kind, id: binding.recipe_id, version: binding.version });
    }
  }
  return issues;
}
