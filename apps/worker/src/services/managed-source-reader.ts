import { managedSourceStore } from "../repositories/managed-source-store.ts";
import {
  managedMemberCapacity,
  privateNodeConfigSchema,
} from "@palsproxy/contracts";
import { projectManagedNode } from "@palsproxy/subscriptions/managed";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { ReadPrincipal } from "./principal.ts";
import type { Bindings } from "../types.ts";
import type { ManagedGuard } from "../repositories/managed-sources.ts";
import { unseal } from "../crypto/secrets.ts";
import { projectAccess } from "./subscription-access.ts";
import { readAccess, type NodeAccess } from "../repositories/subscription-access.ts";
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
  // One instance per preparation. Never share grants between downloads.
  private access?: Map<string, NodeAccess>;
  async prepare(
    sourceId: string,
    accessMode?: "member_catalog",
    follow?: { sourceRevision: number; matches: (node: RenderNode) => boolean },
    prefetched?: () => Awaited<ReturnType<typeof this.repo.managedSnapshot>>,
  ) {
    const snapshot = prefetched ? prefetched() : await this.repo.managedSnapshot(
      this.p,
      sourceId,
      accessMode,
    );
    if (follow && snapshot.source.revision !== follow.sourceRevision)
      throw new AppError(
        "revision_conflict",
        409,
        "来源标注或配置已改变，请重试。",
      );
    if (this.p.kind === "subscription" && !this.access) {
      const grants = await readAccess(this.env, this.p);
      this.access = new Map();
      for (const grant of grants) {
        if (grant.member_id === this.p.id && !this.access.has(grant.node_id))
          this.access.set(grant.node_id, grant);
      }
    }
    const grants = this.access;
    const nodes: RenderNode[] = [],
      pending: ManagedGuard["nodes"] = [],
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
        const grant = grants?.get(row.node_id);
        if (grants && !grant && !follow) continue;
        if (grant && grant.desired_revision !== row.desired_revision) continue;
        const projected = grant
          ? await projectAccess(this.env, config, [grant])
          : config;
        if (grant && !projected.members.length) continue;
        const node = projectManagedNode(
          {
            source_id: sourceId,
            node_id: row.node_id,
            machine_id: row.machine_id,
            revision: row.revision,
            name: row.name,
            config: projected,
          },
          grant?.access_id ?? this.p.id,
        );
        if (!node) throw new Error("missing grant");
        const candidate: RenderNode = row.observed_region
          ? { ...node, region: row.observed_region, region_source: "agent" }
          : node;
        const version = {
          node_id: row.node_id,
          access_capacity: managedMemberCapacity(config.settings) ?? 1000,
          machine_id: row.machine_id,
          node_revision: row.revision,
          machine_revision: row.machine_revision,
          desired_revision: row.desired_revision,
        };
        if (grants && !grant) {
          // The catalog projection is only for matching, never for delivery.
          if (follow?.matches(candidate)) pending.push(version);
          continue;
        }
        nodes.push(candidate);
        versions.push(version);
      } catch {
        throw new AppError(
          "node_configuration_unavailable",
          409,
          "节点配置无法安全读取。",
        );
      }
    }
    if (pending.length && this.p.kind === "subscription") {
      this.access = undefined;
      await this.repo.follow(this.p, {
        source_id: sourceId,
        source_revision: snapshot.source.revision,
        nodes: pending,
      });
      // Adding grants advances the machine revision. Wait for Agent ACK
      // instead of delivering credentials against the prior snapshot.
      throw new AppError(
        "managed_source_changed",
        409,
        "节点配置正在同步，请稍后刷新。",
      );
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
