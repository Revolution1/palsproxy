import { recipeCopyInputSchema } from "@palsproxy/contracts";
import { builtinRecipes } from "../catalog/recipes.ts";
import { AppError } from "./errors.ts";
import { RecipeService } from "./recipes.ts";
import { idempotent } from "./idempotency.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
export function listBuiltinRecipes(kind?: string) {
  if (kind !== undefined && kind !== "template" && kind !== "script")
    throw new AppError("invalid_input", 400, "资产类型无效。");
  return {
    items: builtinRecipes.items
      .filter((item) => !kind || item.bundle.payload.kind === kind)
      .map(({ bundle, ...item }) => ({
        ...item,
        kind: bundle.payload.kind,
        target: bundle.target,
        sdk_version: bundle.sdk_version,
      })),
  };
}
export function readBuiltinRecipe(slug: string, version: number) {
  const item = builtinRecipes.items.find(
    (item) => item.slug === slug && item.version === version,
  );
  if (!item) throw new AppError("not_found", 404, "内置资产版本不存在。");
  return item;
}
export async function copyBuiltinRecipe(
  env: Bindings,
  p: Principal,
  slug: string,
  raw: unknown,
  key?: string,
) {
  const input = recipeCopyInputSchema.parse(raw),
    creator = new RecipeService(env, p);
  return idempotent(
    env,
    creator.repo,
    p,
    "POST /builtin-recipes/" + slug + "/copies",
    key,
    input,
    (prepare) => {
      if (p.kind === "key" && !p.policy?.recipes?.allow_create)
        throw new AppError("forbidden", 403, "密钥没有创建资产的权限。");
      const item = readBuiltinRecipe(slug, input.version);
      return creator.persistNew(
        { name: input.name, bundle: item.bundle },
        prepare,
      );
    },
  );
}
