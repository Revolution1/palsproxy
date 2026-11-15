import type { Bindings } from "../types.ts";
import { SourceSyncRepository } from "./source-sync.ts";
import { PgSourceSync, type SourceSyncStore } from "./postgres/source-sync.ts";
export function sourceSyncStore(env: Bindings): SourceSyncStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceSync(env)
    : new SourceSyncRepository(env.DB);
}
