import type { RecipeCopyCheck } from "./recipe-checks.ts";
import { recipeSubscriptionCount } from "./recipe-dependency-access.ts";
import type { Receipt } from "../services/idempotency.ts";
import { z } from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
const content = z
  .string()
  .max(600000)
  .regex(/^v1\.[a-f0-9]{24}\.[a-f0-9]{32,}$/);
const inputSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(80),
    kind: z.enum(["script", "template"]),
    ciphertext: content,
  })
  .strict();
export type RecipeVersionRow = {
  id: string;
  name: string;
  kind: "script" | "template";
  revision: number;
  last_version: number;
  latest_version: number;
  previous_version: number | null;
  next_version: number | null;
  version: number;
  content_ciphertext: string;
  created_at: string;
};
/** Internal encrypted storage. Public upload contracts and Key scopes are not exposed yet. */
export class RecipeRepository extends CircleRepository {
  keyGuard(
    p: Principal,
    scope: "recipes:read" | "recipes:write",
    id: string,
    create = false,
  ) {
    if (p.kind !== "key") return [];
    const guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value=?) AND ${create ? "json_extract(k.resource_policy,'$.recipes.allow_create')=1 AND json_type(k.resource_policy,'$.recipes.existing_ids')='array' AND COALESCE(json_array_length(k.resource_policy,'$.recipes.existing_ids'),0)<100" : "EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.recipes.existing_ids') WHERE value=?)"}) THEN 1 ELSE 0 END`,
        guard,
        p.hash,
        scope,
        ...(create ? [] : [id]),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  shareGuards(p: Principal, id: string, revision: number, version: number) {
    const guard = crypto.randomUUID();
    return [
      ...this.principalGuard(p),
      ...this.keyGuard(p, "recipes:read", id),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id JOIN members m ON m.id=r.owner_id WHERE s.recipe_id=? AND s.revision=? AND s.published_version=? AND m.status='active') THEN 1 ELSE 0 END`,
        guard,
        id,
        revision,
        version,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async create(
    p: Principal,
    input: z.infer<typeof inputSchema>,
    createdAt = new Date().toISOString(),
    check?: RecipeCopyCheck,
  ) {
    const data = inputSchema.parse(input),
      now = z.iso.datetime().parse(createdAt);
    await this.write(p, "recipe.created", data.id, [
      ...(check
        ? this.shareGuards(p, check.id, check.revision, check.version)
        : []),
      ...this.keyGuard(p, "recipes:write", data.id, true),
      this.statement(
        "INSERT INTO recipes(id,owner_id,name,kind,revision,created_at,updated_at) VALUES(?,?,?,?,1,?,?)",
        data.id,
        p.id,
        data.name,
        data.kind,
        now,
        now,
      ),
      this.statement(
        "INSERT INTO recipe_versions(recipe_id,version,content_ciphertext,created_at) VALUES(?,1,?,?)",
        data.id,
        data.ciphertext,
        now,
      ),
      ...(p.kind === "key"
        ? [
            this.statement(
              "UPDATE api_keys SET resource_policy=json_insert(resource_policy,'$.recipes.existing_ids[#]',?) WHERE token_hash=?",
              data.id,
              p.hash,
            ),
            ...this.guard(),
          ]
        : []),
    ]);
  }
  async append(
    p: Principal,
    id: string,
    revision: number,
    ciphertext: string,
    createdAt = new Date().toISOString(),
  ) {
    z.uuid().parse(id);
    z.number()
      .int()
      .min(1)
      .max(Number.MAX_SAFE_INTEGER - 1)
      .parse(revision);
    content.parse(ciphertext);
    const now = new Date().toISOString();
    await this.write(p, "recipe.version_uploaded", id, [
      ...this.keyGuard(p, "recipes:write", id),
      this.statement(
        "UPDATE recipes SET revision=revision+1,last_version=last_version+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND last_version<9007199254740991",
        now,
        id,
        p.id,
        revision,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO recipe_versions(recipe_id,version,content_ciphertext,created_at) SELECT id,last_version,?,? FROM recipes WHERE id=?",
        ciphertext,
        now,
        id,
      ),
    ]);
  }
  async head(p: Principal, id: string) {
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, "recipes:write", id),
        this.statement(
          "SELECT id,name,kind,revision,last_version FROM recipes WHERE id=? AND owner_id=?",
          id,
          p.id,
        ),
      ]);
      const row = results.at(-1)!.results[0] as
        | {
            id: string;
            name: string;
            kind: "template" | "script";
            revision: number;
            last_version: number;
          }
        | undefined;
      if (!row) throw new AppError("not_found", 404, "资产不存在或不可访问。");
      return row;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "资产不存在或不可访问。");
      throw error;
    }
  }
  async version(
    p: Principal,
    id: string,
    version: number,
    scope: "recipes:read" | "recipes:write" = "recipes:read",
  ) {
    z.uuid().parse(id);
    z.number().int().positive().max(Number.MAX_SAFE_INTEGER).parse(version);
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...this.keyGuard(p, scope, id),
        this.statement(
          "SELECT r.id,r.name,r.kind,r.revision,r.last_version,(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id) AS latest_version,(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id AND version<v.version) AS previous_version,(SELECT MIN(version) FROM recipe_versions WHERE recipe_id=r.id AND version>v.version) AS next_version,v.version,v.content_ciphertext,v.created_at FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=? AND r.owner_id=? AND v.version=?",
          id,
          p.id,
          version,
        ),
      ]);
      const row = results.at(-1)!.results[0] as RecipeVersionRow | undefined;
      if (!row)
        throw new AppError("not_found", 404, "编排版本不存在或不可访问。");
      return row;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "编排版本不存在或不可访问。");
      throw error;
    }
  }
  override async readReceipt(p: Principal, id: string) {
    const keyCheck =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='recipes:write') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.recipes.existing_ids') WHERE value=a.id))"
        : "";
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          "SELECT r.*,CASE WHEN r.resource_kind='recipe' AND EXISTS(SELECT 1 FROM recipes a WHERE a.id=r.resource_id AND a.owner_id=? " +
            keyCheck +
            ") THEN 1 ELSE 0 END AS available FROM operation_receipts r WHERE r.id=?",
          p.id,
          ...(p.kind === "key" ? [p.hash] : []),
          id,
        ),
      ]);
      return results.at(-1)!.results[0] as
        (Receipt & { available: number }) | null;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("revision_conflict", 409, "权限已改变。");
      throw error;
    }
  }
  async list(p: Principal, cursor: string, kind?: "template" | "script") {
    const guard = crypto.randomUUID();
    const count = recipeSubscriptionCount(
      p,
      "sub.template_recipe_id=r.id OR sub.script_recipe_id=r.id",
    );
    try {
      const results = await this.db.batch([
        ...this.principalGuard(p),
        ...(p.kind === "key"
          ? [
              this.statement(
                "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM api_keys k WHERE token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='recipes:read')) THEN 1 ELSE 0 END",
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
          `SELECT r.id,r.name,r.kind,r.revision,v.version,v.created_at,'stored' AS state,
             ${count.sql} AS subscription_count
           FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id) WHERE r.owner_id=? AND r.id>? ` +
            (p.kind === "key"
              ? "AND EXISTS(SELECT 1 FROM api_keys k,json_each(k.resource_policy,'$.recipes.existing_ids') a WHERE k.token_hash=? AND a.value=r.id)"
              : "") +
            (kind ? " AND r.kind=?" : "") +
            " ORDER BY r.id LIMIT 51",
          ...count.args,
          p.id,
          cursor,
          ...(p.kind === "key" ? [p.hash] : []),
          ...(kind ? [kind] : []),
        ),
      ]);
      return results.at(-1)!.results as Array<{ id: string }>;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("forbidden", 403, "没有编排读取权限。");
      throw error;
    }
  }
  readGuards(p: Principal, id: string, version?: number) {
    const guard = crypto.randomUUID();
    return [
      ...this.principalGuard(p),
      ...this.keyGuard(p, "recipes:read", id),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM recipes r WHERE r.id=? AND r.owner_id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM recipe_versions v WHERE v.recipe_id=r.id AND v.version=?))) THEN 1 ELSE 0 END",
        guard,
        id,
        p.id,
        version ?? null,
        version ?? null,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
}
