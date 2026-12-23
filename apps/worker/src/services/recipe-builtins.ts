import { activeRoutingRules } from "./routing-rules.ts";
import { officialRouting, builtinRecipeSchema, recipeCopyInputSchema } from "@palsproxy/contracts";
import { builtinRecipes } from "../catalog/recipes.ts";
import { AppError } from "./errors.ts";
import { RecipeService } from "./recipes.ts";
import { idempotent } from "./idempotency.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
// Show one entry per example, keeping fixed-version links and copies intact.
const current = builtinRecipes.items.filter(item =>
  !builtinRecipes.items.some(other => other.slug === item.slug && other.version > item.version),
);
export function listBuiltinRecipes(kind?: string) {
  if (kind !== undefined && kind !== "template" && kind !== "script")
    throw new AppError("invalid_input", 400, "资产类型无效。");
  return {
    items: current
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
// The versioned SDK source stays immutable. Only an explicit live preview
// or copy gets a snapshot of strictly validated service data, never a URL.
export async function builtinSnapshot(env: Bindings, slug: string, version: number, active: boolean) {
  const item = readBuiltinRecipe(slug, version);
  if (!active || slug !== officialRouting.slug || version !== officialRouting.version) return item;
  const {revision, sets} = await activeRoutingRules(env);
  if (revision === 1) return item;
  const {bundle} = item;
  const source = "const siteRuleSnapshot = " + JSON.stringify(sets) + ";\n" + bundle.payload.source;
  return builtinRecipeSchema.parse({ ...item, bundle: { ...bundle, payload: { ...bundle.payload, source } } });
}
export async function copyBuiltinRecipe(
  env: Bindings,
  p: Principal,
  slug: string,
  raw: unknown,
  key?: string,
  active = false,
) {
  const input = recipeCopyInputSchema.parse(raw),
    creator = new RecipeService(env, p);
  return idempotent(
    env,
    creator.repo,
    p,
    "POST /builtin-recipes/" + slug + "/copies",
    key,
    { ...input, active },
    async (prepare) => {
      const item = await builtinSnapshot(env, slug, input.version, active);
      return creator.persistNew(
        { name: input.name, bundle: item.bundle },
        prepare,
      );
    },
  );
}
