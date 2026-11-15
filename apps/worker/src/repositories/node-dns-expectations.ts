import type { Receipt } from "../services/idempotency.ts";
import {
  nodeDNSCheckSchema,
  nodeDNSObservation,
  nodeDNSExpectationSchema,
  type nodeDNSExpectationInputSchema,
  type z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { compareDNS } from "../domain/node-dns-comparison.ts";
export class NodeDNSExpectationsRepository extends CircleRepository {
  async readReceipt(p: Principal, id: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT r.*,CASE WHEN r.resource_kind='node' AND EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id WHERE n.id=r.resource_id AND m.owner_id=? AND n.archived_at IS NULL ${this.access(p, "machines:write")}) THEN 1 ELSE 0 END AS available FROM operation_receipts r WHERE r.id=?`,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
        id,
      ),
    ]);
    return (
      (result.at(-1)!.results[0] as
        (Receipt & { available: number }) | undefined) ?? null
    );
  }
  private access(p: Principal, scope: "machines:read" | "machines:write") {
    return p.kind === "key"
      ? `AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='${scope}') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))`
      : "";
  }
  async read(p: Principal, machineId: string, nodeId: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT COALESCE(e.revision,1) AS revision,e.node_revision AS bound_revision,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS node_revision,COALESCE(e.ipv4,'[]') AS ipv4,COALESCE(e.ipv6,'[]') AS ipv6,d.observation FROM node_instances n JOIN machines m ON m.id=n.machine_id LEFT JOIN node_dns_expectations e ON e.node_id=n.id LEFT JOIN node_dns_observations d ON d.node_id=n.id WHERE m.id=? AND n.id=? AND m.owner_id=? AND n.archived_at IS NULL ${this.access(p, "machines:read")}`,
        machineId,
        nodeId,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = result.at(-1)!.results[0] as
      | {
          revision: number;
          bound_revision: number | null;
          node_revision: number;
          ipv4: string;
          ipv6: string;
          observation: string | null;
        }
      | undefined;
    if (!row) throw new AppError("not_found", 404, "节点不存在或不可访问。");
    const data = {
      ...row,
      ipv4: JSON.parse(row.ipv4) as string[],
      ipv6: JSON.parse(row.ipv6) as string[],
    };
    const observed = nodeDNSObservation(
      machineId,
      nodeId,
      row.node_revision,
      row.observation
        ? nodeDNSCheckSchema.parse(JSON.parse(row.observation))
        : null,
    );
    const { observation, ...safe } = data;
    return nodeDNSExpectationSchema.parse({
      machine_id: machineId,
      node_id: nodeId,
      ...safe,
      comparison: compareDNS(data, observed),
      valid_until: observed.valid_until,
    });
  }
  async save(
    p: Principal,
    machineId: string,
    nodeId: string,
    revision: number,
    input: z.infer<typeof nodeDNSExpectationInputSchema>,
  ) {
    const guard = crypto.randomUUID();
    await this.write(p, "node.dns_expectation.updated", nodeId, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id LEFT JOIN node_dns_expectations e ON e.node_id=n.id WHERE m.id=? AND n.id=? AND m.owner_id=? AND n.archived_at IS NULL AND COALESCE(e.revision,1)=? AND COALESCE(e.revision,1)<9007199254740991 AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=? ${this.access(p, "machines:write")}) THEN 1 ELSE 0 END`,
        guard,
        machineId,
        nodeId,
        p.id,
        revision,
        input.node_revision,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        "INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(?,?,?,?,?) ON CONFLICT(node_id) DO UPDATE SET revision=excluded.revision,node_revision=excluded.node_revision,ipv4=excluded.ipv4,ipv6=excluded.ipv6",
        nodeId,
        revision + 1,
        input.node_revision,
        JSON.stringify(input.ipv4),
        JSON.stringify(input.ipv6),
      ),
    ]);
  }
}
