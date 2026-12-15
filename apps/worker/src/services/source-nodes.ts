import {publicXHTTPSettings,retainXHTTPExtra,validationIssues} from "@palsproxy/contracts";
import { SourceService } from "./sources.ts";
import { SourceLifecycleService } from "./source-lifecycle.ts";
import {
  sourceNodeResponseSchema,
  sourceNodeImpactSchema,
  manualNodeSchema,
  manualNodeSettingsSchema,
  type ManualNode,
  type Source,
  type ManualNodeEdit,
} from "@palsproxy/contracts";
import { unseal, secretDigest } from "../crypto/secrets.ts";
import { sourceIdentities } from "./source-identities.ts";
import { idempotent } from "./idempotency.ts";
import type { SourceImpactSnapshot } from "../repositories/source-lifecycle.ts";
import { AppError } from "./errors.ts";

type StoredNode = ManualNode & { id: string };
export class SourceNodeService extends SourceService {
  async readAll(id: string, writing = false) {
    const source = await this.owned(id);
    if (source.kind !== "manual")
      throw new AppError(
        "source_kind_mismatch",
        400,
        "仅手动来源支持逐节点维护。",
      );
    const snapshot = await this.repo.snapshot(source.snapshot_id, id);
    if (!snapshot)
      throw new AppError("storage_unavailable", 503, "来源快照不可用。");
    const nodes = JSON.parse(
      await unseal(
        this.env.DATA_ENCRYPTION_KEY,
        snapshot.sealed_nodes,
        JSON.stringify(["source", id, snapshot.id]),
      ),
    ) as StoredNode[];
    await this.repo.assertNodeRead(this.p, source, writing);
    return { source, nodes };
  }
  async getNode(id: string, nodeId: string) {
    const { source, nodes } = await this.readAll(id),
      node = nodes.find((n) => n.id === nodeId);
    if (!node) throw new AppError("not_found", 404, "节点不存在。");
    const { password: _password, id: _id, ...connection } = node;
    const settings = connection.protocol === "ss" ? (({plugin_password,...safe})=>safe)(connection) : (connection.protocol === "hysteria" || connection.protocol === "hysteria2") ? (({obfs_password,...safe})=>safe)(connection) : connection.protocol === "tuic" ? (({uuid, ...safe}) => safe)(connection) : connection;
    const safe = publicXHTTPSettings(settings);
    return sourceNodeResponseSchema.parse({
      source_id: id,
      ...(connection.protocol==="ss"&&connection.plugin_password?{plugin_password_configured:true}:{}),
      revision: source.revision,
      id: nodeId,
      node: manualNodeSettingsSchema.parse(safe.settings),
      ...(safe.xhttp_extra_configured ? {xhttp_extra_configured:true} : {}),
    });
  }
  nodeToken(id: string, nodeId: string, snapshot: SourceImpactSnapshot) {
    return secretDigest(
      this.env.DATA_ENCRYPTION_KEY,
      JSON.stringify(["source-node-impact", id, nodeId, snapshot]),
    );
  }
  async nodeImpact(id: string, nodeId: string) {
    const { nodes } = await this.readAll(id);
    if (!nodes.some((n) => n.id === nodeId))
      throw new AppError("not_found", 404, "节点不存在。");
    const service = new SourceLifecycleService(this.env, this.p),
      { snapshot, own } = await service.inspect(id, false, nodeId);
    const refs = JSON.parse(snapshot.dependencies) as { fixed: number }[];
    return sourceNodeImpactSchema.parse({
      ...service.summary(
        id,
        snapshot,
        own,
        await this.nodeToken(id, nodeId, snapshot),
      ),
      node_id: nodeId,
      all_subscriptions: refs.filter((r) => !r.fixed).length,
      fixed_subscriptions: refs.filter((r) => r.fixed).length,
    });
  }
  async saveNodes(
    source: Source,
    nodes: ManualNode[],
    previous: StoredNode[],
    action: "source.node_added" | "source.node_updated" | "source.node_deleted",
    impact?: { nodeId: string; snapshot: SourceImpactSnapshot },
  ) {
    const { id, revision } = source;
    const snapshot = await this.snapshot(id, nodes, previous, source.nodes);
    await this.repo.replace(
      this.p,
      id,
      revision,
      snapshot,
      await this.repo.plan(
        this.p,
        id,
        await sourceIdentities(this.env.DATA_ENCRYPTION_KEY, this.p.id, nodes),
      ),
      undefined,
      undefined,
      { action, impact },
    );
    return JSON.parse(snapshot.safe_nodes) as { id: string }[];
  }
  async addNode(id: string, revision: number, node: ManualNode, key?: string) {
    return idempotent(
      this.env,
      this.repo,
      this.p,
      "POST /sources/" + id + "/nodes",
      key,
      { revision, node },
      async (prepare) => {
        const { source, nodes } = await this.readAll(id, true);
        if (source.revision !== revision || source.status !== "active")
          throw new AppError("revision_conflict", 409, "来源已改变或归档。");
        if (nodes.length >= 100)
          throw new AppError(
            "source_node_limit",
            409,
            "每个手动来源最多 100 个节点。",
          );
        const next = [
          ...nodes.map(({ id: _id, ...n }) => n),
          manualNodeSchema.parse(node),
        ];
        const snapshot = await this.snapshot(id, next, nodes, source.nodes),
          safe = JSON.parse(snapshot.safe_nodes) as { id: string }[];
        const result = {
          ok: true as const,
          node_id: safe.at(-1)!.id,
          revision: revision + 1,
        };
        await prepare(result, "source", id);
        await this.repo.replace(
          this.p,
          id,
          revision,
          snapshot,
          await this.repo.plan(
            this.p,
            id,
            await sourceIdentities(
              this.env.DATA_ENCRYPTION_KEY,
              this.p.id,
              next,
            ),
          ),
          undefined,
          undefined,
          { action: "source.node_added" },
        );
        return result;
      },
    );
  }
  async updateNode(
    id: string,
    nodeId: string,
    revision: number,
    input: ManualNodeEdit,
    token: string,
  ) {
    const { source, nodes } = await this.readAll(id, true),
      index = nodes.findIndex((n) => n.id === nodeId);
    if (index < 0) throw new AppError("not_found", 404, "节点不存在。");
    const impact = await this.confirmImpact(id, nodeId, revision, token);
    if (source.revision !== revision || source.status !== "active")
      throw new AppError("revision_conflict", 409, "来源已改变或归档。");
    const next = nodes.map(({ id: _id, ...n }) => n);
    const replacement = manualNodeSchema.safeParse(retainXHTTPExtra({
      ...input,
      password: input.password ?? nodes[index].password,
      ...(input.protocol==="ss"?{plugin_password: input.plugin_password ?? (nodes[index].protocol==="ss"&&nodes[index].plugin?.type===input.plugin?.type?nodes[index].plugin_password:undefined)}:{}),
      ...((input.protocol === "hysteria" || input.protocol === "hysteria2") ? {obfs_password:input.obfs_enabled ? input.obfs_password ?? (nodes[index].protocol === input.protocol ? nodes[index].obfs_password : undefined) : undefined} : {}),
      ...(input.protocol === "tuic" ? {uuid: input.uuid ?? (nodes[index].protocol === "tuic" ? nodes[index].uuid : undefined)} : {}),
    },nodes[index]));
    if(!replacement.success)throw new AppError("invalid_input",400,"节点设置无效，请检查连接参数和凭证。",false,validationIssues(replacement.error.issues.map(issue=>({...issue,path:["node",...issue.path]}))));
    next[index]=replacement.data;
    const saved = await this.saveNodes(
      source,
      next,
      nodes,
      "source.node_updated",
      impact,
    );
    return {
      ok: true as const,
      node_id: saved[index].id,
      revision: revision + 1,
    };
  }
  async deleteNode(
    id: string,
    nodeId: string,
    revision: number,
    token: string,
  ) {
    const { source, nodes } = await this.readAll(id, true);
    if (!nodes.some((n) => n.id === nodeId))
      throw new AppError("not_found", 404, "节点不存在。");
    const impact = await this.confirmImpact(id, nodeId, revision, token);
    if (source.revision !== revision || source.status !== "active")
      throw new AppError("revision_conflict", 409, "来源已改变或归档。");
    await this.saveNodes(
      source,
      nodes.filter((n) => n.id !== nodeId).map(({ id: _id, ...n }) => n),
      nodes,
      "source.node_deleted",
      impact,
    );
  }
  async confirmImpact(
    id: string,
    nodeId: string,
    revision: number,
    token: string,
  ) {
    const { snapshot } = await new SourceLifecycleService(
      this.env,
      this.p,
    ).inspect(id, true, nodeId);
    if (
      snapshot.revision !== revision ||
      token !== (await this.nodeToken(id, nodeId, snapshot))
    )
      throw new AppError(
        "source_impact_changed",
        409,
        "节点引用已改变，请重新核对影响。",
      );
    return { nodeId, snapshot };
  }
}
