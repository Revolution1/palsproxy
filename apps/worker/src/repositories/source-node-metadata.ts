import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { PgSources } from "./postgres/sources.ts";
import type { NodeMetadata } from "@palsproxy/contracts";
import type { Principal } from "../services/principal.ts";
import { SourceRepository } from "./sources.ts";

export class SourceNodeMetadataRepository extends SourceRepository {
  updateMetadata(
    p: Principal,
    id: string,
    nodeId: string,
    revision: number,
    metadata: NodeMetadata,
  ) {
    return this.write(p, "source.node_metadata_updated", id, [
      this.statement(
        `UPDATE sources SET revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND status='active' AND deleted_at IS NULL AND (
          (kind='managed' AND EXISTS(SELECT 1 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id WHERE b.source_id=sources.id AND n.id=? AND n.archived_at IS NULL)) OR
          (kind<>'managed' AND EXISTS(SELECT 1 FROM source_snapshots snapshot,json_each(snapshot.safe_nodes) node WHERE snapshot.id=sources.snapshot_id AND snapshot.source_id=sources.id AND json_extract(node.value,'$.id')=?))
        )`,
        id,
        p.id,
        revision,
        nodeId,
        nodeId,
      ),
      ...this.guard(),
      this.statement(
        "INSERT INTO source_node_metadata(source_id,node_id,region,tags,blocked_hostnames) VALUES(?,?,?,?,?) ON CONFLICT(source_id,node_id) DO UPDATE SET region=excluded.region,tags=excluded.tags,blocked_hostnames=excluded.blocked_hostnames",
        id,
        nodeId,
        metadata.region,
        JSON.stringify(metadata.tags),
        JSON.stringify(metadata.blocked_hostnames ?? []),
      ),
    ]);
  }
}

export type SourceNodeMetadataStore = Pick<
  SourceNodeMetadataRepository,
  | "list"
  | "snapshot"
  | "updateMetadata"
  | "receipt"
  | "readReceipt"
  | "cleanReceipts"
>;
class PgSourceNodeMetadata extends PgSources {
  async updateMetadata(
    p: Principal,
    id: string,
    nodeId: string,
    revision: number,
    metadata: NodeMetadata,
  ) {
    await this.perform(
      "source_metadata",
      p,
      {
        id,
        node_id: nodeId,
        revision,
        metadata,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  }
}
export function sourceNodeMetadataStore(
  env: Bindings,
  p: Principal,
): SourceNodeMetadataStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgSourceNodeMetadata(env, p)
    : new SourceNodeMetadataRepository(env.DB);
}
