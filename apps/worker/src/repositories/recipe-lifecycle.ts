import { RecipeRepository } from "./recipes.ts";
import type { Principal } from "../services/principal.ts";
import type { Receipt } from "../services/idempotency.ts";
import { AppError } from "../services/errors.ts";
export class RecipeLifecycleRepository extends RecipeRepository {
  async deletion(
    p: Principal,
    id: string,
    scope: "recipes:read" | "recipes:write" = "recipes:read",
    version?: number,
  ) {
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, scope, id),
        this.statement(
          `SELECT r.id,r.revision,(SELECT COUNT(*) FROM recipe_versions v WHERE v.recipe_id=r.id) AS version_count,
          EXISTS(SELECT 1 FROM subscriptions s WHERE (s.template_recipe_id=r.id AND (? IS NULL OR s.template_version=?)) OR (s.script_recipe_id=r.id AND (? IS NULL OR s.script_version=?))) AS has_subscriptions,
          (SELECT published_version FROM recipe_shares s WHERE s.recipe_id=r.id AND (? IS NULL OR s.published_version=?)) AS published_version,
          (SELECT MAX(version) FROM recipe_versions v WHERE v.recipe_id=r.id AND (? IS NULL OR v.version<>?)) AS remaining_version
          FROM recipes r WHERE r.id=? AND r.owner_id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM recipe_versions v WHERE v.recipe_id=r.id AND v.version=?))`,
          version ?? null,
          version ?? null,
          version ?? null,
          version ?? null,
          version ?? null,
          version ?? null,
          version ?? null,
          version ?? null,
          id,
          p.id,
          version ?? null,
          version ?? null,
        ),
      ]);
      const row = results.at(-1)!.results[0] as
        | {
            id: string;
            revision: number;
            version_count: number;
            has_subscriptions: number;
            published_version: number | null;
            remaining_version: number | null;
          }
        | undefined;
      if (!row)
        throw new AppError("not_found", 404, "资产或版本不存在或不可访问。");
      return {
        ...row,
        ...(version === undefined ? {} : { version }),
        has_subscriptions: !!row.has_subscriptions,
        can_delete:
          !row.has_subscriptions &&
          row.published_version === null &&
          (version === undefined || row.version_count > 1),
      };
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "资产不存在或不可访问。");
      throw error;
    }
  }
  async removeVersion(
    p: Principal,
    id: string,
    revision: number,
    version: number,
  ) {
    await this.write(p, "recipe.version_deleted", id, [
      ...this.keyGuard(p, "recipes:write", id),
      this.statement(
        `UPDATE recipes SET revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND revision<9007199254740991
        AND EXISTS(SELECT 1 FROM recipe_versions v WHERE v.recipe_id=recipes.id AND v.version=?)
        AND (SELECT COUNT(*) FROM recipe_versions v WHERE v.recipe_id=recipes.id)>1
        AND NOT EXISTS(SELECT 1 FROM subscriptions s WHERE (s.template_recipe_id=recipes.id AND s.template_version=?) OR (s.script_recipe_id=recipes.id AND s.script_version=?))
        AND NOT EXISTS(SELECT 1 FROM recipe_shares s WHERE s.recipe_id=recipes.id AND s.published_version=?)`,
        new Date().toISOString(),
        id,
        p.id,
        revision,
        version,
        version,
        version,
        version,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO recipe_deletion_guards(recipe_id) VALUES(?)",
        id,
      ),
      this.statement(
        "DELETE FROM recipe_versions WHERE recipe_id=? AND version=?",
        id,
        version,
      ),
      ...this.guard(),
      this.statement(
        "DELETE FROM recipe_deletion_guards WHERE recipe_id=?",
        id,
      ),
    ]);
  }
  async remove(p: Principal, id: string, revision: number) {
    const guard = crypto.randomUUID();
    await this.write(p, "recipe.deleted", id, [
      ...this.keyGuard(p, "recipes:write", id),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM recipes r WHERE r.id=? AND r.owner_id=? AND r.revision=? AND NOT EXISTS(SELECT 1 FROM subscriptions s WHERE s.template_recipe_id=r.id OR s.script_recipe_id=r.id) AND NOT EXISTS(SELECT 1 FROM recipe_shares s WHERE s.recipe_id=r.id AND s.published_version IS NOT NULL)) THEN 1 ELSE 0 END`,
        guard,
        id,
        p.id,
        revision,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement("DELETE FROM recipe_shares WHERE recipe_id=?", id),
      this.statement(
        "INSERT INTO recipe_deletion_guards(recipe_id) VALUES(?)",
        id,
      ),
      this.statement("DELETE FROM recipe_versions WHERE recipe_id=?", id),
      this.statement(
        "DELETE FROM recipe_deletion_guards WHERE recipe_id=?",
        id,
      ),
      this.statement("DELETE FROM recipes WHERE id=? AND owner_id=?", id, p.id),
      ...this.guard(),
      this.statement(
        "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.recipes.existing_ids',json(COALESCE((SELECT json_group_array(value) FROM json_each(resource_policy,'$.recipes.existing_ids') WHERE value<>?),'[]'))) WHERE EXISTS(SELECT 1 FROM json_each(resource_policy,'$.recipes.existing_ids') WHERE value=?)",
        id,
        id,
      ),
    ]);
  }
  /** Used only for credential-bound DELETE receipts; upload/copy receipts still require a live asset. */
  override async readReceipt(p: Principal, id: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT r.*,CASE WHEN r.resource_kind='recipe' ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='recipes:write') AND (NOT EXISTS(SELECT 1 FROM recipes a WHERE a.id=r.resource_id) OR EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.recipes.existing_ids') WHERE value=r.resource_id)))" : ""} THEN 1 ELSE 0 END AS available FROM operation_receipts r WHERE r.id=?`,
        ...(p.kind === "key" ? [p.hash] : []),
        id,
      ),
    ]);
    return result.at(-1)!.results[0] as
      (Receipt & { available: number }) | null;
  }
}
