import {
  managedSourceFiltersSchema,
  type SourceGovernanceInput,
} from "@palsproxy/contracts";
import {
  sourceGovernanceStore,
  type SourceGovernanceStore,
} from "../repositories/source-governance-store.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
export class SourceGovernanceService {
  readonly repo: SourceGovernanceStore;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.repo = sourceGovernanceStore(env);
    this.p = p;
  }
  list(query: unknown) {
    const parsed = managedSourceFiltersSchema.safeParse(query);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "治理查询参数无效。");
    return this.repo.listManaged(
      this.p,
      parsed.data.cursor,
      parsed.data.q,
      parsed.data.state,
      parsed.data.attention,
      parsed.data.source_id,
    );
  }
  async update(id: string, revision: number, input: SourceGovernanceInput) {
    await this.repo.govern(this.p, id, revision, input);
    return { ok: true as const };
  }
}
