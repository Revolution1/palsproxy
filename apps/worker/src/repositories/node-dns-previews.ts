import { machineDNSAccess } from "./machine-dns-access.ts";
import {
  nodeDNSPreviewSchema,
  type nodeDNSPreviewInputSchema,
  type z,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
export class NodeDNSPreviewsRepository extends CircleRepository {
  protected access(p: Principal, write: boolean) {
    return machineDNSAccess(p, write);
  }
  // Only read-back of an already submitted immutable intent may outlive its node version.
  // Preparation and the one-shot submission claim always require an exact revision.
  protected query(p: Principal, write: boolean, recovering = false) {
    return `FROM node_instances n JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.owner_id=m.owner_id
      WHERE m.id=? AND n.id=? AND m.owner_id=? AND n.archived_at IS NULL
      AND d.id=? AND d.status='active' AND d.revision=?
      AND (SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)${recovering ? ">=" : "="}? ${this.access(p, write)}`;
  }
  protected values(
    p: Principal,
    machine: string,
    node: string,
    input: Pick<
      z.infer<typeof nodeDNSPreviewInputSchema>,
      "connection_id" | "connection_revision" | "node_revision"
    >,
  ) {
    return [
      machine,
      node,
      p.id,
      input.connection_id,
      input.connection_revision,
      input.node_revision,
      ...(p.kind === "key" ? [p.hash] : []),
    ];
  }
  async authorize(
    p: Principal,
    machine: string,
    node: string,
    input: z.infer<typeof nodeDNSPreviewInputSchema>,
    recovering = false,
  ) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT n.id ${this.query(p, true, recovering)}`,
        ...this.values(p, machine, node, input),
      ),
    ]);
    if (!result.at(-1)!.results.length)
      throw new AppError(
        "revision_conflict",
        409,
        "节点或 DNS 授权已变化，请重新检查。",
      );
  }
  async save(
    p: Principal,
    data: z.infer<typeof nodeDNSPreviewSchema>,
    intent: z.infer<typeof nodeDNSPreviewInputSchema>,
    startedAt: string,
    authority: string | null,
    records: string | null,
  ) {
    const guard = crypto.randomUUID();
    await this.write(p, "node.dns_preview.created", data.node_id, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 ${this.query(p, true)}) AND ?>unixepoch() THEN 1 ELSE 0 END`,
        guard,
        ...this.values(p, data.machine_id, data.node_id, intent),
        data.expires_at,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        `INSERT INTO node_dns_previews(node_id,id,connection_id,node_revision,connection_revision,started_at,expires_at,preview,intent,authority_fingerprint,records_fingerprint) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(node_id) DO UPDATE SET id=excluded.id,connection_id=excluded.connection_id,node_revision=excluded.node_revision,connection_revision=excluded.connection_revision,started_at=excluded.started_at,expires_at=excluded.expires_at,preview=excluded.preview,intent=excluded.intent,authority_fingerprint=excluded.authority_fingerprint,records_fingerprint=excluded.records_fingerprint WHERE excluded.started_at>node_dns_previews.started_at`,
        data.node_id,
        data.id,
        data.connection_id,
        data.node_revision,
        data.connection_revision,
        startedAt,
        data.expires_at,
        JSON.stringify(data),
        JSON.stringify(intent),
        authority,
        records,
      ),
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) VALUES(?,CASE WHEN changes()=1 THEN 1 ELSE 0 END)",
        guard,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ]);
  }
  async read(p: Principal, machine: string, node: string) {
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT v.preview,v.expires_at,EXISTS(SELECT 1 FROM dns_operations o WHERE o.preview_id=v.id) AS consumed,d.revision AS connection_revision,(SELECT MAX(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS node_revision FROM node_dns_previews v JOIN node_instances n ON n.id=v.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=v.connection_id WHERE m.id=? AND n.id=? AND m.owner_id=? AND n.archived_at IS NULL AND d.owner_id=m.owner_id AND d.status='active' ${this.access(p, false)}`,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = result.at(-1)!.results[0] as
      | {
          preview: string;
          consumed: number;
          expires_at: number;
          connection_revision: number;
          node_revision: number;
        }
      | undefined;
    if (!row) throw new AppError("not_found", 404, "预览不存在或不可访问。");
    const preview = nodeDNSPreviewSchema.parse(JSON.parse(String(row.preview)));
    if (
      Number(row.expires_at) <= Math.floor(Date.now() / 1000) ||
      row.connection_revision !== preview.connection_revision ||
      row.node_revision !== preview.node_revision
    )
      throw new AppError("revision_conflict", 409, "预览已失效，请重新检查。");
    return { ...preview, consumed: Boolean(row.consumed) };
  }
}
