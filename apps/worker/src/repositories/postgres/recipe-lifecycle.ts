import { z, recipeDeletionSchema } from "@palsproxy/contracts";
import { PgRecipes, recipeReceiptSchema } from "./recipes.ts";
import type { RecipeLifecycleRepository } from "../recipe-lifecycle.ts";
export class PgRecipeLifecycle extends PgRecipes {
  deletion: RecipeLifecycleRepository["deletion"] = (
    p,
    id,
    scope = "recipes:read",
    version,
  ) =>
    this.call(
      "recipe_deletion",
      p,
      { id, scope, version },
      recipeDeletionSchema.extend({
        remaining_version: z.number().int().nullable(),
      }),
    );
  removeVersion: RecipeLifecycleRepository["removeVersion"] = async (
    p,
    id,
    revision,
    version,
  ) => {
    await this.call(
      "recipe_delete_version",
      p,
      {
        id,
        revision,
        version,
        receipt: this.receipt,
        updated_at: new Date().toISOString(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  remove: RecipeLifecycleRepository["remove"] = async (p, id, revision) => {
    await this.call(
      "recipe_delete",
      p,
      {
        id,
        revision,
        receipt: this.receipt,
        updated_at: new Date().toISOString(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  override readReceipt: RecipeLifecycleRepository["readReceipt"] = (
    p,
    receipt_id,
  ) =>
    this.call(
      "recipe_delete_receipt",
      p,
      { receipt_id },
      recipeReceiptSchema.nullable(),
    );
}
