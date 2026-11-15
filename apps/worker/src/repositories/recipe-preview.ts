import { sourceReadGuards } from "./source-read-guards.ts";
import { DistributionRepository } from "./distribution.ts";

import { RecipeRepository } from "./recipes.ts";
import { SourceRepository } from "./sources.ts";
import {
  ManagedSourceRepository,
  type ManagedGuard,
} from "./managed-sources.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class RecipePreviewRepository extends RecipeRepository {
  async assertCurrent(
    p: Principal,
    id: string | null,
    version: number | null,
    candidates: { id: string; revision: number }[],
    managed: ManagedGuard[],
    script?: { recipe_id: string; version: number },
  ) {
    const sourceGuards = sourceReadGuards(
      new SourceRepository(this.db),
      p,
      candidates,
    );
    try {
      await this.db.batch([
        ...(id !== null && version !== null
          ? this.readGuards(p, id, version)
          : this.principalGuard(p)),
        ...(script ? this.readGuards(p, script.recipe_id, script.version) : []),
        ...new DistributionRepository(this.db).scopeGuard(
          p,
          [],
          "sources:read",
        ),
        ...sourceGuards,
        ...managed.flatMap((guard) =>
          new ManagedSourceRepository(this.db).currentGuard(p, guard),
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "编排或来源权限已改变，请重新试运行。",
        );
      throw error;
    }
  }
}
