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
};
export type SourceActor = Principal | SourceRefreshActor;
export type SourceReadActor = ReadPrincipal | SourceRefreshActor;
