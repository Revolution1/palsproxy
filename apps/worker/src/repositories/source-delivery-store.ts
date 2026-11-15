import type { Bindings } from "../types.ts";
import { SourceUsageRepository } from "./source-usage.ts";
import { PgSourceDelivery } from "./postgres/source-delivery.ts";
export type SourceDeliveryStore = Pick<
  SourceUsageRepository,
  "recordDistribution"
>;
export function sourceDeliveryStore(env: Bindings): SourceDeliveryStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceDelivery(env)
    : new SourceUsageRepository(env.DB);
}
