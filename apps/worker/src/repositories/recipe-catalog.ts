import { RecipeRepository } from "./recipes.ts";
import { SubscriptionRepository } from "./subscriptions.ts";
import {
  recipeSubscriptionAccess,
  recipeSubscriptionCount,
} from "./recipe-dependency-access.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";

export class RecipeCatalogRepository extends RecipeRepository {
  async versions(p: Principal, id: string, cursor: number) {
    const count = recipeSubscriptionCount(
      p,
      "(sub.template_recipe_id=r.id AND sub.template_version=v.version) OR (sub.script_recipe_id=r.id AND sub.script_version=v.version)",
    );
    try {
      const result = await this.db.batch([
        ...this.readGuards(p, id),
        this.statement(
          `SELECT r.id,r.name,r.kind,r.revision,v.version,v.created_at,'stored' AS state,${count.sql} AS subscription_count FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=? AND (?=0 OR v.version<?) ORDER BY v.version DESC LIMIT 51`,
          ...count.args,
          id,
          cursor,
          cursor,
        ),
        this.statement("SELECT MAX(version) AS revision FROM recipe_versions WHERE recipe_id=?", id),
      ]);
      return {
        rows: result.at(-2)!.results as Record<string, unknown>[],
        latest: (result.at(-1)!.results[0] as { revision: number }).revision,
      };
    } catch (error) {
      return this.failure(error);
    }
  }
  async dependencies(
    p: Principal,
    id: string,
    cursor: string,
    version?: number,
  ) {
    const access = recipeSubscriptionAccess(p);
    try {
      const result = await this.db.batch([
        ...this.readGuards(p, id, version),
        ...new SubscriptionRepository(this.db).keyGuard(
          p,
          "subscriptions:read",
          null,
        ),
        this.statement(
          `SELECT sub.id,sub.name,sub.status,
      CASE WHEN sub.template_recipe_id=? AND (? IS NULL OR sub.template_version=?) THEN sub.template_version ELSE NULL END AS template_version,
      CASE WHEN sub.script_recipe_id=? AND (? IS NULL OR sub.script_version=?) THEN sub.script_version ELSE NULL END AS script_version
      FROM subscriptions sub WHERE ${access.sql} AND sub.id>? AND ((sub.template_recipe_id=? AND (? IS NULL OR sub.template_version=?)) OR (sub.script_recipe_id=? AND (? IS NULL OR sub.script_version=?))) ORDER BY sub.id LIMIT 51`,
          id,
          version ?? null,
          version ?? null,
          id,
          version ?? null,
          version ?? null,
          ...access.args,
          cursor,
          id,
          version ?? null,
          version ?? null,
          id,
          version ?? null,
          version ?? null,
        ),
      ]);
      return result.at(-1)!.results as {
        id: string;
        name: string;
        status: string;
        template_version: number | null;
        script_version: number | null;
      }[];
    } catch (error) {
      return this.failure(error);
    }
  }
  private failure(error: unknown): never {
    if (String(error).includes("CHECK constraint failed"))
      throw new AppError("not_found", 404, "资产不存在或不可访问。");
    throw error;
  }
}
