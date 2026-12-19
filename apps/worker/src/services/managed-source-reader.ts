import { managedSourceStore } from "../repositories/managed-source-store.ts";
import { managedMemberCapacity, privateNodeConfigSchema } from "@palsproxy/contracts";
import { projectManagedNode } from "@palsproxy/subscriptions/managed";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { ReadPrincipal } from "./principal.ts";
import type { Bindings } from "../types.ts";
import type { ManagedGuard } from "../repositories/managed-sources.ts";
import { unseal } from "../crypto/secrets.ts";
import { projectAccess } from "./subscription-access.ts";
import { readAccess } from "../repositories/subscription-access.ts";
import { AppError } from "./errors.ts";

/** Internal preparation only. Call assertCurrent on the guard at the final
 * distribution boundary; do not expose the prepared result as an HTTP API.
 */
export class ManagedSourceReader {
  readonly repo: ReturnType<typeof managedSourceStore>;
  readonly env: Bindings;
  readonly p: ReadPrincipal;
  constructor(env: Bindings, p: ReadPrincipal) {
    this.env = env;
    this.p = p;
    this.repo = managedSourceStore(env);
  }
  async prepare(sourceId: string, accessMode?: "member_catalog") {
    const snapshot = await this.repo.managedSnapshot(this.p, sourceId, accessMode);
    const grants=this.p.kind==="subscription"?await readAccess(this.env,this.p):null;
    const nodes: RenderNode[] = [],
      versions: ManagedGuard["nodes"] = [];
    for (const row of snapshot.nodes) {
      try {
        const config = privateNodeConfigSchema.parse(
          JSON.parse(
            await unseal(
              this.env.DATA_ENCRYPTION_KEY,
              row.config_ciphertext,
              `node:${row.node_id}:${row.revision}`,
            ),
          ),
        );
        const members = JSON.parse(row.member_ids) as string[];
        if (
          members.length !== config.members.length ||
          config.members.some((m) => !members.includes(m.member_id))
        )
          throw new Error("mismatch");
        const grant=grants?.find(item=>item.node_id===row.node_id&&item.member_id===this.p.id);
        if(grants && (!grant || grant.desired_revision!==row.desired_revision))continue;
        const projected=grant?await projectAccess(this.env,config,[grant]):config;
        if(grant && !projected.members.length)continue;
        const node = projectManagedNode(
          {
            source_id: sourceId,
            node_id: row.node_id,
            machine_id: row.machine_id,
            revision: row.revision,
            name: row.name,
            config:projected,
          },
          grant?.access_id??this.p.id,
        );
        if (!node) throw new Error("missing grant");
        nodes.push(row.observed_region ? { ...node, region: row.observed_region, region_source: "agent" } : node);
        versions.push({
          node_id: row.node_id,
          access_capacity: managedMemberCapacity(config.settings)??1000,
          machine_id: row.machine_id,
          node_revision: row.revision,
          machine_revision: row.machine_revision,
          desired_revision: row.desired_revision,
        });
      } catch {
        throw new AppError(
          "node_configuration_unavailable",
          409,
          "节点配置无法安全读取。",
        );
      }
    }
    if (!nodes.length)
      throw new AppError("subscription_empty", 409, "当前没有可用节点。");
    return {
      nodes,
      guard: {
        source_id: sourceId,
        source_revision: snapshot.source.revision,
        nodes: versions,
      } satisfies ManagedGuard,
    };
  }
}
