import type { Bindings } from "../types.ts";
import { SourceLifecycleRepository } from "./source-lifecycle.ts";
import { PgSourceLifecycle } from "./postgres/source-lifecycle.ts";
export type SourceLifecycleStore = Pick<
  SourceLifecycleRepository,
  "impact" | "lifecycle"
>;
export function sourceLifecycleStore(env: Bindings): SourceLifecycleStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceLifecycle(env)
    : new SourceLifecycleRepository(env.DB);
}
