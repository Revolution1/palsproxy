import type { Bindings } from "../types.ts";
import type { Principal } from "../services/principal.ts";
import { SourceSharingRepository } from "./source-sharing.ts";
import { PgSourceSharing } from "./postgres/source-sharing.ts";
export type SourceSharingStore = Pick<
  SourceSharingRepository,
  | "inspect"
  | "save"
  | "group"
  | "status"
  | "accountGraph"
  | "assertPolicyPreview"
>;
export function sourceSharingStore(
  env: Bindings,
  p: Principal,
): SourceSharingStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceSharing(env, p)
    : new SourceSharingRepository(env.DB);
}
