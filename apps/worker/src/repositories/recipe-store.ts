import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { RecipeRepository } from "./recipes.ts";
import { PgRecipes } from "./postgres/recipes.ts";
export type RecipeStore = Pick<
  RecipeRepository,
  | "create"
  | "append"
  | "head"
  | "version"
  | "list"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export function recipeStore(env: Bindings, p: Principal): RecipeStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgRecipes(env, p)
    : new RecipeRepository(env.DB);
}

export type RecipeCatalogStore = Pick<
  import("./recipe-catalog.ts").RecipeCatalogRepository,
  "versions" | "dependencies"
>;
