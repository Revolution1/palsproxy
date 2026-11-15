import type { Principal, ReadPrincipal } from "./principal.ts";

// This authority is deliberately separate from an HTTP Principal.
export type SourceRefreshAuthority = {
  kind: "source_refresh";
  source_id: string;
  owner_id: string;
  generation: number;
  owner_epoch: number;
  revision: number;
};

export type SourceRefreshActor = {
  kind: "source_refresh";
  id: string;
  authority: SourceRefreshAuthority;
  key?: Pick<Principal, "key_id" | "hash" | "scopes" | "policy">;
};
export type SourceActor = Principal | SourceRefreshActor;
export type SourceReadActor = ReadPrincipal | SourceRefreshActor;

export function sourceActorKey(actor: SourceActor) {
  return actor.kind === "key"
    ? actor
    : actor.kind === "source_refresh"
      ? actor.key
      : undefined;
}
