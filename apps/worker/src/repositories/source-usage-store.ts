import type { Bindings } from "../types.ts";
import { SourceUsageReader } from "./source-usage-reader.ts";
import { PgSourceUsage } from "./postgres/source-usage.ts";
export type SourceUsageStore = Pick<
  SourceUsageReader,
  "summaries" | "listDistribution"
>;
export function sourceUsageStore(env: Bindings): SourceUsageStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceUsage(env)
    : new SourceUsageReader(env.DB);
}
