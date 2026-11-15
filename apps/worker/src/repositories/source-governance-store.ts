import type { Bindings } from "../types.ts";
import { SourceGovernanceRepository } from "./source-governance.ts";
import { PgSourceGovernance } from "./postgres/source-governance.ts";
export type SourceGovernanceStore = Pick<
  SourceGovernanceRepository,
  "listManaged" | "govern"
>;
export function sourceGovernanceStore(env: Bindings): SourceGovernanceStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceGovernance(env)
    : new SourceGovernanceRepository(env.DB);
}
