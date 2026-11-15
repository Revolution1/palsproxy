import { PgStorageRetention } from "../repositories/postgres/storage-retention.ts";
import { retentionBudgetCeiling } from "../domain/storage-retention.ts";
import { AppError } from "./errors.ts";
import { StorageRetentionRepository } from "../repositories/storage-retention.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import type { StorageRetentionInput } from "@palsproxy/contracts";
export class StorageRetentionService {
  readonly repo: Pick<StorageRetentionRepository, "read" | "update" | "run">;
  readonly principal: Principal;
  readonly maximumBudget: number;
  constructor(env: Bindings, principal: Principal) {
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgStorageRetention(env)
        : new StorageRetentionRepository(env.DB);
    this.principal = principal;
    this.maximumBudget = retentionBudgetCeiling(
      env.DEPLOYMENT_RESOURCE_PROFILE,
    );
  }
  read() {
    return this.repo.read(this.principal, Date.now(), this.maximumBudget);
  }
  update(revision: number, input: StorageRetentionInput) {
    if (input.budget_bytes > this.maximumBudget)
      throw new AppError("invalid_input", 400, "数据库预算超出部署方案上限。");
    return this.repo.update(this.principal, revision, input);
  }
}
