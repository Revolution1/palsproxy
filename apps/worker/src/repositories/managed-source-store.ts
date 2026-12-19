import type { Bindings } from "../types.ts";
import { ManagedSourceRepository } from "./managed-sources.ts";
import { PgManagedSources } from "./postgres/managed-sources.ts";
export function managedSourceStore(
  env: Bindings,
): Pick<ManagedSourceRepository, "managedSnapshot" | "assertCurrent" | "follow"> {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgManagedSources(env)
    : new ManagedSourceRepository(env.DB);
}
