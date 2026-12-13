import {
  nodeDNSCheckSchema,
  nodeDNSObservation,
  type z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class NodeDNSRepository extends CircleRepository {
  async read(
    p: Principal,
    machineId: string,
    nodeId: string,
    now = Date.now(),
  ) {
    let results;
    try {
      results = await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `SELECT (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS revision,d.observation FROM node_instances n JOIN machines m ON m.id=n.machine_id LEFT JOIN node_dns_observations d ON d.node_id=n.id WHERE m.id=? AND n.id=? AND m.owner_id=? AND n.archived_at IS NULL`,
          machineId,
          nodeId,
          p.id,
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("not_found", 404, "节点不存在或不可访问。");
      throw error;
    }
    const row = results.at(-1)!.results[0] as
      { revision: number; observation: string | null } | undefined;
    if (!row) throw new AppError("not_found", 404, "节点不存在或不可访问。");
    return nodeDNSObservation(
      machineId,
      nodeId,
      row.revision,
      row.observation
        ? nodeDNSCheckSchema.parse(JSON.parse(row.observation))
        : null,
      now,
    );
  }
  async save(
    p: Principal,
    input: z.infer<typeof nodeDNSCheckSchema>,
    startedAt: string,
  ) {
    const data = nodeDNSCheckSchema.parse(input),
      guard = crypto.randomUUID();
    try {
      await this.db.batch([
        ...this.principalGuard(p),
        this.statement(
          `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id WHERE m.id=? AND n.id=? AND m.owner_id=? AND n.archived_at IS NULL AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=?) THEN 1 ELSE 0 END`,
          guard,
          data.machine_id,
          data.node_id,
          p.id,
          data.node_revision,
        ),
        this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
        this.statement(
          "INSERT INTO node_dns_observations(node_id,machine_id,node_revision,started_at,observation) VALUES(?,?,?,?,?) ON CONFLICT(node_id) DO UPDATE SET machine_id=excluded.machine_id,node_revision=excluded.node_revision,started_at=excluded.started_at,observation=excluded.observation WHERE excluded.node_revision>node_dns_observations.node_revision OR excluded.started_at>node_dns_observations.started_at",
          data.node_id,
          data.machine_id,
          data.node_revision,
          startedAt,
          JSON.stringify(data),
        ),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "节点或访问权限已变化，请重新检查。",
        );
      throw error;
    }
  }
}
