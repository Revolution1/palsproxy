import type { Receipt } from "../services/idempotency.ts";
import { NodeDNSPreviewsRepository } from "./node-dns-previews.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
type BindingRow = {
  operation_id: string;
  node_id: string;
  node_revision: number;
  revision: number;
  name: string;
  connection_id: string;
  connection_name: string;
  connection_status: "active" | "revoked";
  created_at: number;
  records: string;
  available: number;
  detached_at?: number;
  reason?: string;
};
export class DNSBindingsRepository extends NodeDNSPreviewsRepository {
  // Compose only inside a caller's authorized archive transaction and DNS guard.
  detachForArchive(nodeId: string) {
    return this.detachStatements(nodeId, "node_archived");
  }
  private detachStatements(nodeId: string, reason: "node_archived" | "manual") {
    return [
      this.statement(
        "INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason) SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,unixepoch(),? FROM node_domain_bindings WHERE node_id=?",
        reason,
        nodeId,
      ),
      this.statement(
        "DELETE FROM node_domain_bindings WHERE node_id=?",
        nodeId,
      ),
    ];
  }
  async detach(
    p: Principal,
    machine: string,
    node: string,
    operationId: string,
    revision: number,
  ) {
    const guard = crypto.randomUUID();
    await this.write(p, "node.dns_binding.detached", node, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_domain_bindings b JOIN node_instances n ON n.id=b.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=b.connection_id WHERE m.id=? AND n.id=? AND n.archived_at IS NULL AND b.owner_id=? AND m.owner_id=b.owner_id AND d.owner_id=b.owner_id AND b.operation_id=? AND b.revision=? ${this.access(p, true)}) AND NOT EXISTS(SELECT 1 FROM dns_operations WHERE node_id=? AND state NOT IN ('confirmed','cancelled')) THEN 1 ELSE 0 END`,
        guard,
        machine,
        node,
        p.id,
        operationId,
        revision,
        ...(p.kind === "key" ? [p.hash] : []),
        node,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      ...this.detachStatements(node, "manual"),
    ]);
  }
  override async readReceipt(p: Principal, id: string) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT r.*,EXISTS(SELECT 1 FROM (SELECT node_id,operation_id,owner_id,connection_id FROM node_domain_bindings UNION ALL SELECT node_id,operation_id,owner_id,connection_id FROM node_domain_binding_history) b JOIN node_instances n ON n.id=b.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=b.connection_id WHERE b.operation_id=r.resource_id AND r.resource_kind='dns_binding' AND b.owner_id=? AND m.owner_id=b.owner_id AND d.owner_id=b.owner_id ${this.access(p, true)}) AS available FROM operation_receipts r WHERE r.id=?`,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
        id,
      ),
    ]);
    return (
      (rows.at(-1)!.results[0] as
        (Receipt & { available: number }) | undefined) ?? null
    );
  }
  async binding(p: Principal, machine: string, node: string) {
    const key =
      p.kind === "key"
        ? "AND EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=? AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='machines:read') AND EXISTS(SELECT 1 FROM json_each(k.scopes) WHERE value='dns:read') AND EXISTS(SELECT 1 FROM json_each(k.resource_policy,'$.machines.existing_ids') WHERE value=m.id))"
        : "";
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT n.id FROM node_instances n JOIN machines m ON m.id=n.machine_id WHERE m.id=? AND n.id=? AND m.owner_id=? ${key}`,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...["node_domain_bindings", "node_domain_binding_history"].map(
        (table, index) =>
          this.statement(
            `SELECT b.*,o.node_revision,d.name AS connection_name,d.status AS connection_status,CASE WHEN 1=1 ${this.access(p, false)} THEN 1 ELSE 0 END AS available FROM ${table} b JOIN node_instances n ON n.id=b.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=b.connection_id JOIN dns_operations o ON o.id=b.operation_id WHERE n.id=? AND m.id=? AND b.owner_id=? AND m.owner_id=b.owner_id AND d.owner_id=b.owner_id ${index ? "AND b.reason<>'updated' ORDER BY b.detached_at DESC,b.operation_id DESC LIMIT 1" : ""}`,
            ...(p.kind === "key" ? [p.hash] : []),
            node,
            machine,
            p.id,
          ),
      ),
    ]);
    const [authorization, active, history] = rows.slice(-3);
    if (!authorization.results.length)
      throw new AppError("not_found", 404, "节点绑定不存在或不可访问。");
    const a = active.results[0] as BindingRow | undefined,
      h = history.results[0] as BindingRow | undefined;
    if ([a, h].some((row) => row && !row.available))
      throw new AppError("not_found", 404, "节点绑定不存在或不可访问。");
    return { active: a ?? null, latest_detached: h ?? null };
  }
}
