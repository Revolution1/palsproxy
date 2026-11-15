import type { SourceActor } from "../services/source-actor.ts";
import type { Bindings } from "../types.ts";
import { SourceRepository } from "./sources.ts";
import { PgSources } from "./postgres/sources.ts";
export type SourceStore = Pick<
  SourceRepository,
  | "list"
  | "snapshot"
  | "remote"
  | "ownerName"
  | "plan"
  | "create"
  | "replace"
  | "update"
  | "record"
  | "importSettings"
  | "enqueue"
  | "assertNodeRead"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
export function sourceStore(env: Bindings, p: SourceActor): SourceStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSources(env, p)
    : new SourceRepository(env.DB);
}
