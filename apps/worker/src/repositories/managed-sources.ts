import { authorizedAccessSQL } from "./subscription-access.ts";
import type {
  ReadPrincipal,
  SubscriptionPrincipal,
} from "../services/principal.ts";
import { sourceReadAccess } from "./source-access.ts";
import { SourceRepository } from "./sources.ts";
import { AppError } from "../services/errors.ts";
import { z } from "@palsproxy/contracts";

export const managedGuardSchema = z
  .object({
    source_id: z.uuid(),
    source_revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    nodes: z
      .array(
        z
          .object({
            node_id: z.uuid(),
            access_capacity: z.number().int().min(1).max(1000).optional(),
            machine_id: z.uuid(),
            node_revision: z
              .number()
              .int()
              .positive()
              .max(Number.MAX_SAFE_INTEGER),
            machine_revision: z
              .number()
              .int()
              .positive()
              .max(Number.MAX_SAFE_INTEGER),
            desired_revision: z
              .number()
              .int()
              .positive()
              .max(Number.MAX_SAFE_INTEGER),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .refine(
    (v) => new Set(v.nodes.map((n) => n.node_id)).size === v.nodes.length,
  );
export type ManagedGuard = z.infer<typeof managedGuardSchema>;

/** Internal only. Returning a snapshot does not authorize serving bytes:
 * the eventual distribution transaction must recheck source and node revisions.
 */
export class ManagedSourceRepository extends SourceRepository {
  /** Statements must execute in the same batch as the final distribution write. */
  currentGuard(
    p: ReadPrincipal,
    expected: ManagedGuard,
    now = Date.now(),
    accessMode?: "member_catalog" | "follow",
  ) {
    const parsed = managedGuardSchema.safeParse(expected);
    if (
      !parsed.success ||
      !Number.isSafeInteger(now) ||
      now < 0 ||
      now > 8640000000000000
    )
      throw new AppError("invalid_input", 400, "来源版本校验无效。");
    const allowIdle =
      accessMode === "follow" ||
      (accessMode === "member_catalog" &&
        p.kind !== "subscription" &&
        p.kind !== "subscription_generation");
    const data = parsed.data,
      access = sourceReadAccess(p),
      guard = crypto.randomUUID();
    return [
      ...this.principalGuard(p),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.id=? AND s.revision=? AND s.kind='managed' AND s.status='active' AND s.distribution_paused=0 AND s.deleted_at IS NULL AND ${access.sql}) THEN 1 ELSE 0 END`,
        guard,
        data.source_id,
        data.source_revision,
        ...access.args,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN NOT EXISTS(
     SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
      SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id
      JOIN node_config_versions v ON v.node_id=n.id AND v.revision=json_extract(j.value,'$.node_revision') AND v.sealed=1
      WHERE b.source_id=? AND n.id=json_extract(j.value,'$.node_id') AND n.machine_id=json_extract(j.value,'$.machine_id')
      AND m.owner_id=s.owner_id AND n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired'
      AND NOT EXISTS(SELECT 1 FROM node_connection_metadata cm WHERE cm.node_id=n.id AND cm.deferred_revision=m.desired_revision
        ${allowIdle ? "AND cm.deferred='certificate'" : ""})
      AND m.revision=json_extract(j.value,'$.machine_revision') AND m.desired_revision=json_extract(j.value,'$.desired_revision')
      AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
      AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.revision=v.revision AND g.member_id=?)
      AND m.last_received_at>=? AND m.last_received_at<=? AND (json_extract(m.heartbeat,'$.core_state')='running'
       ${!allowIdle ? "" : `OR (json_extract(m.heartbeat,'$.core_state')='stopped' AND NOT EXISTS (SELECT 1 FROM (${authorizedAccessSQL}) a WHERE a.node_id=n.id))`})
      AND json_extract(m.heartbeat,'$.applied_revision')=m.desired_revision
     )) THEN 1 ELSE 0 END`,
        guard,
        JSON.stringify(data.nodes),
        data.source_id,
        p.id,
        new Date(now - 90000).toISOString(),
        new Date(now).toISOString(),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  syncAccess(id: string, managed: ManagedGuard[], appendOnly = false) {
    const bindings = new Map<string, { source: string; capacity: number }>();
    for (const source of managed)
      for (const node of source.nodes) {
        const existing = bindings.get(node.node_id);
        if (!existing || existing.source > source.source_id)
          bindings.set(node.node_id, {
            source: source.source_id,
            capacity: node.access_capacity ?? 1000,
          });
      }
    const selection = JSON.stringify(
      [...bindings].map(([node, binding]) => ({
        node,
        ...binding,
        id: crypto.randomUUID(),
      })),
    );
    return [
      ...(appendOnly
        ? []
        : [
            this.statement(
              `UPDATE subscription_node_access SET retired=1,enabled=0
        WHERE subscription_id=? AND retired=0 AND NOT EXISTS(
          SELECT 1 FROM json_each(?) j WHERE j.value->>'node'=node_id AND j.value->>'source'=source_id)`,
              id,
              selection,
            ),
          ]),
      this.statement(
        `INSERT INTO subscription_node_access(access_id,node_id,source_id,subscription_id,member_id,slot,enabled)
        SELECT j.value->>'id', j.value->>'node',j.value->>'source',s.id,s.owner_id,
         COALESCE((SELECT MIN(a.slot+1) FROM subscription_node_access a
            WHERE a.node_id=j.value->>'node' AND a.retired=0 AND NOT EXISTS(
             SELECT 1 FROM subscription_node_access b WHERE b.node_id=a.node_id AND b.retired=0 AND b.slot=a.slot+1)
             AND EXISTS(SELECT 1 FROM subscription_node_access z WHERE z.node_id=a.node_id AND z.retired=0 AND z.slot=0)),0),
         s.status='active' FROM subscriptions s,json_each(?) j WHERE s.id=? AND NOT EXISTS(
          SELECT 1 FROM subscription_node_access a WHERE a.subscription_id=s.id AND a.node_id=j.value->>'node' AND a.retired=0)`,
        selection,
        id,
      ),
      this.statement(
        `INSERT INTO subscription_capacity_guard(ok)
       SELECT 0 FROM json_each(?) j JOIN subscription_node_access a ON a.node_id=j.value->>'node'
       WHERE a.subscription_id=? AND a.retired=0 AND a.slot>=j.value->>'capacity' LIMIT 1`,
        selection,
        id,
      ),
    ];
  }

  // Only add newly selected nodes. A refresh of one source must never retire
  // grants on other sources or rotate credentials already in use.
  async follow(p: SubscriptionPrincipal, expected: ManagedGuard) {
    try {
      await this.db.batch([
        ...this.currentGuard(p, expected, Date.now(), "follow"),
        ...this.syncAccess(p.subscription_id, [expected], true),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "managed_source_changed",
          409,
          "自建节点容量或授权已变化，请刷新。",
        );
      throw error;
    }
  }

  async assertCurrent(
    p: ReadPrincipal,
    expected: ManagedGuard,
    now = Date.now(),
  ) {
    try {
      await this.db.batch(this.currentGuard(p, expected, now));
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "managed_source_changed",
          409,
          "节点授权、配置或运行状态已改变，请刷新。",
        );
      throw error;
    }
  }
  async managedSnapshot(
    p: ReadPrincipal,
    sourceId: string,
    _accessMode?: "member_catalog",
  ) {
    if (!z.uuid().safeParse(sourceId).success)
      throw new AppError("invalid_input", 400, "来源 ID 无效。");
    const access = sourceReadAccess(p),
      guard = crypto.randomUUID();
    let results;
    try {
      results = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM sources s JOIN members m ON m.id=s.owner_id WHERE s.id=? AND s.kind='managed' AND s.status='active' AND s.distribution_paused=0 AND s.deleted_at IS NULL AND ${access.sql}) THEN 1 ELSE 0 END`,
          guard,
          sourceId,
          ...access.args,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement("SELECT id,revision FROM sources WHERE id=?", sourceId),
        this.statement(
          `SELECT n.id AS node_id,n.name,n.machine_id,m.revision AS machine_revision,m.desired_revision,json_extract(m.heartbeat,'$.observed_region') AS observed_region,v.revision,v.config_ciphertext,
     (SELECT json_group_array(member_id) FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids
     FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id
     JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
     WHERE b.source_id=? AND m.owner_id=s.owner_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
     AND NOT EXISTS(SELECT 1 FROM node_connection_metadata cm WHERE cm.node_id=n.id AND cm.deferred_revision=m.desired_revision AND cm.deferred='certificate')
     AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.revision=v.revision AND g.member_id=?) ORDER BY n.id LIMIT 101`,
          sourceId,
          p.id,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "来源不存在或不可访问。");
      throw error;
    }
    const nodes = results.at(-1)!.results as Array<{
      node_id: string;
      name: string;
      machine_id: string;
      machine_revision: number;
      desired_revision: number;
      revision: number;
      observed_region?: string | null;
      config_ciphertext: string;
      member_ids: string;
    }>;
    if (nodes.length > 100)
      throw new AppError(
        "node_configuration_unavailable",
        409,
        "来源节点超过限制。",
      );
    return {
      source: results.at(-2)!.results[0] as { id: string; revision: number },
      nodes,
    };
  }
}
