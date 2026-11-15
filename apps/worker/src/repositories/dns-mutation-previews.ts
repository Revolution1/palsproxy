import { NodeDNSPreviewsRepository } from "./node-dns-previews.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import type { DNSMutationPreviewInput } from "../domain/dns-mutation-preview.ts";
export class DNSMutationPreviewsRepository extends NodeDNSPreviewsRepository {
  private bindingQuery(p: Principal) {
    return `${this.query(p, true)} AND EXISTS(SELECT 1 FROM node_domain_bindings b WHERE b.node_id=n.id AND b.owner_id=m.owner_id AND b.connection_id=d.id AND b.zone_id=d.zone_id AND b.operation_id=? AND b.revision=? AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=b.name)) AND NOT EXISTS(SELECT 1 FROM dns_operations o WHERE o.node_id=n.id AND o.state NOT IN ('confirmed','cancelled'))`;
  }
  private bindingValues(
    p: Principal,
    machine: string,
    node: string,
    input: DNSMutationPreviewInput,
  ) {
    return [
      ...this.values(p, machine, node, input),
      input.binding_operation_id,
      input.binding_revision,
    ];
  }
  async context(
    p: Principal,
    machine: string,
    node: string,
    input: DNSMutationPreviewInput,
  ) {
    const results = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT b.* FROM node_domain_bindings b WHERE b.node_id=? AND EXISTS(SELECT 1 ${this.bindingQuery(p)})`,
        node,
        ...this.bindingValues(p, machine, node, input),
      ),
    ]);
    const row = results.at(-1)!.results[0] as
      { name: string; zone_id: string; records: string } | undefined;
    if (!row)
      throw new AppError(
        "revision_conflict",
        409,
        "绑定、节点或 DNS 授权已改变。",
      );
    return row;
  }
  async saveMutation(
    p: Principal,
    machine: string,
    node: string,
    input: DNSMutationPreviewInput,
    data: {
      id: string;
      started_at: string;
      expires_at: number;
      preview: unknown;
      intent: unknown;
      authority: string | null;
      records: string | null;
    },
  ) {
    const guard = crypto.randomUUID();
    await this.write(p, "node.dns_preview.created", node, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 ${this.bindingQuery(p)}) AND ?>unixepoch() THEN 1 ELSE 0 END`,
        guard,
        ...this.bindingValues(p, machine, node, input),
        data.expires_at,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        `INSERT INTO node_dns_mutation_previews(node_id,id,binding_operation_id,binding_revision,node_revision,connection_id,connection_revision,started_at,expires_at,preview,intent,authority_fingerprint,records_fingerprint) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(node_id) DO UPDATE SET id=excluded.id,binding_operation_id=excluded.binding_operation_id,binding_revision=excluded.binding_revision,node_revision=excluded.node_revision,connection_id=excluded.connection_id,connection_revision=excluded.connection_revision,started_at=excluded.started_at,expires_at=excluded.expires_at,preview=excluded.preview,intent=excluded.intent,authority_fingerprint=excluded.authority_fingerprint,records_fingerprint=excluded.records_fingerprint WHERE excluded.started_at>node_dns_mutation_previews.started_at`,
        node,
        data.id,
        input.binding_operation_id,
        input.binding_revision,
        input.node_revision,
        input.connection_id,
        input.connection_revision,
        data.started_at,
        data.expires_at,
        JSON.stringify(data.preview),
        JSON.stringify(data.intent),
        data.authority,
        data.records,
      ),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) VALUES(?,CASE WHEN changes()=1 THEN 1 ELSE 0 END)",
        guard,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ]);
  }
  async readMutation(p: Principal, machine: string, node: string) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT v.*,d.status,d.revision AS current_connection_revision,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS current_node_revision,
      EXISTS(SELECT 1 FROM node_domain_bindings b WHERE b.node_id=n.id AND b.operation_id=v.binding_operation_id AND b.revision=v.binding_revision AND b.connection_id=d.id AND b.owner_id=m.owner_id AND b.zone_id=d.zone_id AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=b.name)) AS current_binding,
      EXISTS(SELECT 1 FROM dns_operations o WHERE o.preview_id=v.id) AS consumed
      FROM node_dns_mutation_previews v JOIN node_instances n ON n.id=v.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=v.connection_id WHERE m.id=? AND n.id=? AND n.archived_at IS NULL AND m.owner_id=? AND d.owner_id=m.owner_id ${this.access(p, false)}`,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0] as
      | {
          preview: string;
          expires_at: number;
          node_revision: number;
          connection_revision: number;
          current_node_revision: number;
          current_connection_revision: number;
          current_binding: number;
          status: string;
          consumed: number;
        }
      | undefined;
    if (!row) throw new AppError("not_found", 404, "预览不存在或不可访问。");
    if (
      row.status !== "active" ||
      !row.current_binding ||
      row.current_node_revision !== row.node_revision ||
      row.current_connection_revision !== row.connection_revision ||
      row.expires_at <= Math.floor(Date.now() / 1000)
    )
      throw new AppError("revision_conflict", 409, "预览已失效，请重新检查。");
    return { ...JSON.parse(row.preview), consumed: Boolean(row.consumed) };
  }
}
