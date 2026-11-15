import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { DistributionRepository } from "./distribution.ts";
import { PgDistribution } from "./postgres/distribution.ts";
export type DistributionStore = Pick<
  DistributionRepository,
  "group" | "status" | "assertPolicyAccess" | "set" | "merge"
>;
export function distributionStore(
  env: Bindings,
  p: Principal,
): DistributionStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgDistribution(env, p)
    : new DistributionRepository(env.DB);
}
