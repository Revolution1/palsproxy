import { RecipeRepository } from "./recipes.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class RecipeSharingRepository extends RecipeRepository {
  async sharingPolicy(p: Principal, id: string) {
    try {
      const results = await this.db.batch([
        ...this.readGuards(p, id),
        this.statement("SELECT * FROM recipe_shares WHERE recipe_id=?", id),
      ]);
      return results.at(-1)!.results[0];
    } catch (e) {
      return this.hidden(e);
    }
  }
  async setPolicy(
    p: Principal,
    id: string,
    revision: number,
    version: number | null,
  ) {
    await this.write(p, "recipe.sharing_updated", id, [
      ...this.keyGuard(p, "recipes:write", id),
      this.statement(
        `UPDATE recipe_shares SET published_version=?,revision=revision+1,updated_at=? WHERE recipe_id=? AND revision=? AND revision<9007199254740991 AND EXISTS(SELECT 1 FROM recipes r WHERE r.id=recipe_shares.recipe_id AND r.owner_id=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM recipe_versions v WHERE v.recipe_id=recipe_shares.recipe_id AND v.version=?))`,
        version,
        new Date().toISOString(),
        id,
        revision,
        p.id,
        version,
        version,
      ),
      ...this.guard(),
    ]);
  }
  async shared(p: Principal, id: string) {
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "recipes:read", id),
        this.statement(
          `SELECT r.id,r.name,r.kind,r.owner_id,m.display_name,s.revision AS share_revision,v.version,v.created_at,v.content_ciphertext FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id JOIN members m ON m.id=r.owner_id JOIN recipe_versions v ON v.recipe_id=s.recipe_id AND v.version=s.published_version WHERE r.id=? AND m.status='active'`,
          id,
        ),
      ]);
      const row = results.at(-1)!.results[0];
      if (!row)
        throw new AppError("not_found", 404, "共享资产不存在或不可访问。");
      return row as unknown as SharedRecipeRow;
    } catch (e) {
      return this.hidden(e);
    }
  }
  async shares(p: Principal, cursor: string, kind?: "template" | "script") {
    try {
      const guard = crypto.randomUUID();
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...(p.kind === "key"
          ? [
              this.statement(
                "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k,json_each(k.scopes) scope WHERE k.token_hash=? AND scope.value='recipes:read') THEN 1 ELSE 0 END",
                guard,
                p.hash,
              ),
              this.statement(
                "DELETE FROM auth_transaction_guards WHERE id=?",
                guard,
              ),
            ]
          : []),
        this.statement(
          `SELECT r.id,r.name,r.kind,r.owner_id,m.display_name,s.revision AS share_revision,v.version,v.created_at FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id JOIN members m ON m.id=r.owner_id JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=s.published_version WHERE m.status='active' AND r.id>? ${kind ? "AND r.kind=?" : ""} ${p.kind === "key" ? "AND EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.recipes.existing_ids') grant_id WHERE k.token_hash=? AND grant_id.value=r.id)" : ""} ORDER BY r.id LIMIT 51`,
          cursor,
          ...(kind ? [kind] : []),
          ...(p.kind === "key" ? [p.hash] : []),
        ),
      ]);
      return results.at(-1)!.results as unknown as Omit<
        SharedRecipeRow,
        "content_ciphertext"
      >[];
    } catch (e) {
      return this.hidden(e);
    }
  }
  private hidden(e: unknown): never {
    if (String(e).includes("CHECK constraint failed"))
      throw new AppError("not_found", 404, "共享资产不存在或不可访问。");
    throw e;
  }
}
export type SharedRecipeRow = {
  id: string;
  name: string;
  kind: "template" | "script";
  owner_id: string;
  display_name: string;
  share_revision: number;
  version: number;
  created_at: string;
  content_ciphertext: string;
};
