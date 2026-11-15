import {
  recipeSharingInputSchema,
  recipeSharingSchema,
  recipeSharesSchema,
  recipeShareContentSchema,
  recipeCopyInputSchema,
  recipeBundleSchema,
} from "@palsproxy/contracts";
import {
  RecipeSharingRepository,
  type SharedRecipeRow,
} from "../repositories/recipe-sharing.ts";
import { PgRecipeSharing } from "../repositories/postgres/recipe-sharing.ts";
import { RecipeService } from "./recipes.ts";
import { idempotent } from "./idempotency.ts";
import { unseal } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";
import type { Principal } from "./principal.ts";
import type { Bindings } from "../types.ts";
function metadata(row: Omit<SharedRecipeRow, "content_ciphertext">) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    version: row.version,
    created_at: row.created_at,
    state: "stored" as const,
    share_revision: row.share_revision,
    author: { id: row.owner_id, display_name: row.display_name },
  };
}
export class RecipeSharingService {
  readonly repo: Pick<
    RecipeSharingRepository,
    "sharingPolicy" | "setPolicy" | "shared" | "shares"
  >;
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgRecipeSharing(env, p)
        : new RecipeSharingRepository(env.DB);
    this.env = env;
    this.p = p;
  }
  async policy(id: string) {
    return recipeSharingSchema.parse(await this.repo.sharingPolicy(this.p, id));
  }
  async setPolicy(id: string, revision: number, raw: unknown) {
    const input = recipeSharingInputSchema.parse(raw);
    await this.repo.setPolicy(this.p, id, revision, input.published_version);
  }
  async list(cursor: string, kind?: string) {
    if (kind !== undefined && kind !== "template" && kind !== "script")
      throw new AppError("invalid_input", 400, "资产类型无效。");
    const rows = await this.repo.shares(this.p, cursor, kind);
    return recipeSharesSchema.parse({
      items: rows.slice(0, 50).map(metadata),
      next_cursor: rows.length > 50 ? rows[49].id : null,
    });
  }
  private async bundle(row: SharedRecipeRow) {
    return recipeBundleSchema.parse(
      JSON.parse(
        await unseal(
          this.env.DATA_ENCRYPTION_KEY,
          row.content_ciphertext,
          JSON.stringify(["recipe", row.owner_id, row.id, row.version]),
        ),
      ),
    );
  }
  async read(id: string) {
    const row = await this.repo.shared(this.p, id),
      bundle = await this.bundle(row);
    const current = await this.repo.shared(this.p, id);
    if (current.share_revision !== row.share_revision)
      throw new AppError("revision_conflict", 409, "共享版本已改变。");
    return recipeShareContentSchema.parse({
      ...metadata(current),
      latest_version: current.version,
      bundle,
    });
  }
  async copy(id: string, revision: number, raw: unknown, key?: string) {
    const input = recipeCopyInputSchema.parse(raw),
      creator = new RecipeService(this.env, this.p);
    return idempotent(
      this.env,
      creator.repo,
      this.p,
      "POST /recipe-shares/" + id + "/copies",
      key,
      { revision, ...input },
      async (prepare) => {
        const row = await this.repo.shared(this.p, id);
        if (row.share_revision !== revision || row.version !== input.version)
          throw new AppError("revision_conflict", 409, "共享版本已改变。");
        const bundle = await this.bundle(row);
        return creator.persistNew({ name: input.name, bundle }, prepare, {
          id,
          revision,
          version: input.version,
        });
      },
    );
  }
}
