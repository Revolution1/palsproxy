import { nodeMetadataSchema, type NodeMetadata } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { SourceReader } from "./source-reader.ts";
import {
  sourceNodeMetadataStore,
  type SourceNodeMetadataStore,
} from "../repositories/source-node-metadata.ts";
import { AppError } from "./errors.ts";
import { idempotent } from "./idempotency.ts";

export class SourceNodeMetadataService extends SourceReader {
  readonly p: Principal;
  repo: SourceNodeMetadataStore;
  constructor(env: Bindings, p: Principal) {
    super(env, p);
    this.p = p;
    this.repo = sourceNodeMetadataStore(env, p);
  }
  async update(
    id: string,
    nodeId: string,
    revision: number,
    input: NodeMetadata,
    key?: string,
  ) {
    const metadata = nodeMetadataSchema.parse(input);
    const source = await this.get(id);
    if (source.owner_id !== this.p.id)
      throw new AppError("forbidden", 403, "只有来源所有者可修改标注。");
    return idempotent(
      this.env,
      this.repo,
      this.p,
      `PUT /sources/${id}/nodes/${nodeId}/metadata`,
      key,
      { revision, metadata },
      async (prepare) => {
        if (!source.nodes.some((node) => node.id === nodeId))
          throw new AppError("not_found", 404, "节点不存在。");
        const result = {
          ok: true as const,
          node_id: nodeId,
          revision: revision + 1,
        };
        await prepare(result, "source", id);
        await this.repo.updateMetadata(this.p, id, nodeId, revision, metadata);
        return result;
      },
    );
  }
}
