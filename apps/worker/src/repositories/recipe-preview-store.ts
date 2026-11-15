import type { Bindings } from "../types.ts";
import { RecipePreviewRepository } from "./recipe-preview.ts";
import { PgRecipePreview } from "./postgres/recipe-preview.ts";
export type RecipePreviewStore = Pick<RecipePreviewRepository, "assertCurrent">;
export function recipePreviewStore(env: Bindings): RecipePreviewStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgRecipePreview(env)
    : new RecipePreviewRepository(env.DB);
}
