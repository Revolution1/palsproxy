import {
  recipeBundleSchema,
  recipeVersionsSchema,
  recipeDependenciesSchema,
  z,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { RecipeCatalogRepository } from "../repositories/recipe-catalog.ts";
import { PgRecipes } from "../repositories/postgres/recipes.ts";
import type { RecipeCatalogStore } from "../repositories/recipe-store.ts";
import { AppError } from "./errors.ts";
function versionNumber(raw: string) {
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new AppError("invalid_input", 400, "版本号无效。");
  return Number(raw);
}
export class RecipeCatalogService {
  readonly repo: RecipeCatalogStore;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgRecipes(env, p)
        : new RecipeCatalogRepository(env.DB);
    this.p = p;
  }
  async versions(id: string, cursor = "") {
    const { rows, latest } = await this.repo.versions(
      this.p,
      id,
      cursor ? versionNumber(cursor) : 0,
    );
    const items = recipeVersionsSchema.shape.items.parse(
      rows.slice(0, 50).map((row) => ({
        ...row,
        target: recipeBundleSchema.shape.target.value,
        sdk_version: recipeBundleSchema.shape.sdk_version.value,
      })),
    );
    return recipeVersionsSchema.parse({
      items,
      latest_version: latest,
      next_cursor: rows.length > 50 ? String(items[49].version) : null,
    });
  }
  async dependencies(id: string, cursor = "", version?: string) {
    if (this.p.kind === "key" && !this.p.scopes?.includes("subscriptions:read"))
      throw new AppError("forbidden", 403, "密钥没有订阅读取权限。");
    if (cursor && !z.uuid().safeParse(cursor).success)
      throw new AppError("invalid_input", 400, "依赖游标无效。");
    const rows = await this.repo.dependencies(
      this.p,
      id,
      cursor,
      version === undefined ? undefined : versionNumber(version),
    );
    return recipeDependenciesSchema.parse({
      items: rows
        .slice(0, 50)
        .map(({ template_version, script_version, ...row }) => ({
          ...row,
          bindings: [
            ...(template_version
              ? [{ kind: "template", version: template_version }]
              : []),
            ...(script_version
              ? [{ kind: "script", version: script_version }]
              : []),
          ],
        })),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    });
  }
}
