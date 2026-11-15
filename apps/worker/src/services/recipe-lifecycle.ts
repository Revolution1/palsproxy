import { recipeDeletionSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { RecipeLifecycleRepository } from "../repositories/recipe-lifecycle.ts";
import { PgRecipeLifecycle } from "../repositories/postgres/recipe-lifecycle.ts";
import { idempotent } from "./idempotency.ts";
import { AppError } from "./errors.ts";
export class RecipeLifecycleService {
  readonly env: Bindings;
  readonly p: Principal;
  readonly repo: Pick<
    RecipeLifecycleRepository,
    | "deletion"
    | "remove"
    | "removeVersion"
    | "receipt"
    | "readReceipt"
    | "cleanReceipts"
  >;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgRecipeLifecycle(env, p)
        : new RecipeLifecycleRepository(env.DB);
  }
  async preview(id: string, version?: number) {
    return recipeDeletionSchema.parse(
      await this.repo.deletion(this.p, id, "recipes:read", version),
    );
  }
  async removeVersion(
    id: string,
    revision: number,
    version: number,
    key?: string,
  ) {
    return idempotent(
      this.env,
      this.repo,
      this.p,
      `DELETE /recipes/${id}/versions/${version}`,
      key,
      { revision },
      async (prepare) => {
        const state = await this.repo.deletion(
          this.p,
          id,
          "recipes:write",
          version,
        );
        if (
          state.revision !== revision ||
          !state.can_delete ||
          !state.remaining_version
        )
          throw new AppError(
            "revision_conflict",
            409,
            "版本仍在使用、正在共享、仅剩一个版本或资产已改变，请重新检查。",
          );
        const response = {
          ok: true,
          remaining_version: state.remaining_version,
        };
        await prepare(response, "recipe", id);
        await this.repo.removeVersion(this.p, id, revision, version);
        return response;
      },
    );
  }
  async remove(id: string, revision: number, key?: string) {
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "DELETE /recipes/" + id,
      key,
      { revision },
      async (prepare) => {
        const state = await this.repo.deletion(this.p, id, "recipes:write");
        if (state.revision !== revision || !state.can_delete)
          throw new AppError(
            "revision_conflict",
            409,
            "资产仍被使用、正在共享或版本已改变，请重新检查。",
          );
        const response = { ok: true };
        await prepare(response, "recipe", id);
        await this.repo.remove(this.p, id, revision);
        return response;
      },
    );
  }
}
