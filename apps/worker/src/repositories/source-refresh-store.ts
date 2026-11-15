import type { Bindings } from "../types.ts";
import { SourceRefreshScheduleRepository } from "./source-refresh-schedules.ts";
import { PgSourceRefresh } from "./postgres/source-refresh.ts";
export type SourceRefreshStore = Pick<
  SourceRefreshScheduleRepository,
  "actor" | "dispatchDue" | "invalidateExpired"
>;
export function sourceRefreshStore(env: Bindings): SourceRefreshStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceRefresh(env)
    : new SourceRefreshScheduleRepository(env.DB);
}
