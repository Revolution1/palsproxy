import { dnsMutationPreviewInputSchema } from "../domain/dns-mutation-preview.ts";
import { parseDNSMutation } from "../domain/dns-mutation-recovery.ts";
import type { Receipt } from "../services/idempotency.ts";
import {
  dnsOperationRecoverySchema,
  nodeDNSPreviewSchema,
  nodeDNSPreviewInputSchema,
  z,
} from "@palsproxy/contracts";
import { NodeDNSPreviewsRepository } from "./node-dns-previews.ts";
import type { Principal } from "../services/principal.ts";
import { AppError } from "../services/errors.ts";
import { reconcileDNSCreation } from "../domain/dns-creation-recovery.ts";
import { dnsChangeInputSchema } from "../domain/dns-change-plan.ts";
export const operationSchema = z.object({
  kind: z.enum(["create", "update", "delete"]),
  mutation: z.string().nullable(),
  id: z.uuid(),
  node_id: z.uuid(),
  machine_id: z.uuid(),
  owner_id: z.uuid(),
  connection_id: z.uuid(),
  connection_revision: z.number().int().positive(),
  node_revision: z.number().int().positive(),
  preview_id: z.uuid(),
  zone_id: z.string(),
  name: z.string(),
  preview: z.string(),
  intent: z.string(),
  authority_fingerprint: z.string(),
  records_fingerprint: z.string(),
  expires_at: z.number().int(),
  state: z.enum([
    "prepared",
    "submitting",
    "unconfirmed",
    "conflict",
    "confirmed",
    "cancelled",
  ]),
  revision: z.number().int().positive(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});
type Recovery = z.infer<typeof dnsOperationRecoverySchema>;
type Operation = z.infer<typeof operationSchema>;
// Internal persistence boundary. No method performs provider I/O or grants access.
export class DNSOperationsRepository extends NodeDNSPreviewsRepository {
  protected caller(p: Principal) {
    if (p.kind !== "session" && p.kind !== "key")
      throw new AppError("forbidden", 403, "此身份不能管理 DNS 操作。");
  }
  protected checkedChange() {
    const guard = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) VALUES(?,CASE WHEN changes()=1 THEN 1 ELSE 0 END)",
        guard,
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  async prepare(
    p: Principal,
    machine: string,
    node: string,
    previewId: string,
    operationId: string = crypto.randomUUID(),
  ) {
    this.caller(p);
    z.uuid().parse(previewId);
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT v.* FROM node_dns_previews v JOIN node_instances n ON n.id=v.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=v.connection_id WHERE m.id=? AND n.id=? AND m.owner_id=? AND d.owner_id=m.owner_id AND v.id=? ${this.access(p, true)}`,
        machine,
        node,
        p.id,
        previewId,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = result.at(-1)!.results[0] as
      | {
          preview: string;
          intent: string;
          authority_fingerprint: string | null;
          records_fingerprint: string | null;
        }
      | undefined;
    if (!row) throw new AppError("not_found", 404, "预览不存在或不可访问。");
    const preview = nodeDNSPreviewSchema.parse(JSON.parse(row.preview)),
      intent = nodeDNSPreviewInputSchema.parse(JSON.parse(row.intent));
    if (
      preview.state !== "changes" ||
      !preview.changes.length ||
      !row.authority_fingerprint ||
      !row.records_fingerprint
    )
      throw new AppError("revision_conflict", 409, "预览不能执行。");
    const id = z.uuid().parse(operationId),
      now = Math.floor(Date.now() / 1000);
    await this.write(p, "node.dns_operation.prepared", node, [
      this.statement(
        `INSERT INTO dns_operations(id,node_id,machine_id,owner_id,connection_id,connection_revision,node_revision,preview_id,zone_id,name,preview,intent,authority_fingerprint,records_fingerprint,expires_at,state,revision,created_at,updated_at)
    SELECT ?,n.id,m.id,m.owner_id,d.id,d.revision,?,?,d.zone_id,?,?,?,?,?,?,'prepared',1,?,? ${this.query(p, true)}
    AND ?>unixepoch() AND EXISTS(SELECT 1 FROM node_dns_previews v WHERE v.id=? AND v.node_id=n.id AND v.expires_at>unixepoch() AND v.preview=?)
    AND NOT EXISTS(SELECT 1 FROM node_domain_bindings b WHERE b.node_id=n.id OR (b.zone_id=d.zone_id AND b.name=?))`,
        id,
        preview.node_revision,
        preview.id,
        preview.host,
        JSON.stringify(preview),
        JSON.stringify(intent),
        row.authority_fingerprint,
        row.records_fingerprint,
        preview.expires_at,
        now,
        now,
        ...this.values(p, machine, node, intent),
        preview.expires_at,
        preview.id,
        row.preview,
        preview.host,
      ),
      ...this.checkedChange(),
    ]);
    return this.operation(p, id);
  }
  async operation(p: Principal, id: string, write = true) {
    this.caller(p);
    z.uuid().parse(id);
    const result = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT o.* FROM dns_operations o JOIN machines m ON m.id=o.machine_id JOIN dns_connections d ON d.id=o.connection_id WHERE o.id=? AND o.owner_id=? AND m.owner_id=o.owner_id AND d.owner_id=o.owner_id ${this.access(p, write)}`,
        id,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    if (!result.at(-1)!.results[0])
      throw new AppError("not_found", 404, "操作不存在或不可访问。");
    return operationSchema.parse(result.at(-1)!.results[0]);
  }
  async latest(p: Principal, machine: string, node: string) {
    this.caller(p);
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT o.id FROM dns_operations o JOIN machines m ON m.id=o.machine_id JOIN dns_connections d ON d.id=o.connection_id WHERE m.id=? AND o.node_id=? AND o.owner_id=? AND m.owner_id=o.owner_id AND d.owner_id=o.owner_id ${this.access(p, false)} ORDER BY o.created_at DESC,o.rowid DESC LIMIT 1`,
        machine,
        node,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0] as { id: string } | undefined;
    return row ? this.operation(p, row.id, false) : null;
  }
  async readReceipt(p: Principal, id: string) {
    this.caller(p);
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT r.*,EXISTS(SELECT 1 FROM dns_operations o JOIN machines m ON m.id=o.machine_id JOIN dns_connections d ON d.id=o.connection_id WHERE o.id=r.resource_id AND r.resource_kind='dns_operation' AND o.owner_id=? AND m.owner_id=o.owner_id AND d.owner_id=o.owner_id ${this.access(p, true)}) AS available FROM operation_receipts r WHERE r.id=?`,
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
  protected liveGuard(p: Principal, op: Operation, recovery?: Recovery) {
    const input = {
        ...(op.kind === "create"
          ? nodeDNSPreviewInputSchema.parse(JSON.parse(op.intent))
          : dnsMutationPreviewInputSchema.parse(JSON.parse(op.intent))),
        ...recovery,
      },
      guard = crypto.randomUUID();
    return [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 ${this.query(p, true, ["submitting", "unconfirmed", "conflict"].includes(op.state))} AND d.zone_id=? AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=?)) AND EXISTS(SELECT 1 FROM machines m JOIN dns_connections d ON d.owner_id=m.owner_id WHERE m.id=? AND d.id=? AND m.owner_id=? ${this.access(p, true)}) THEN 1 ELSE 0 END`,
        guard,
        ...this.values(p, op.machine_id, op.node_id, input),
        op.zone_id,
        op.name,
        op.machine_id,
        op.connection_id,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      ...(op.kind === "create" ? [] : this.bindingGuard(op)),
    ];
  }
  protected bindingGuard(op: Operation) {
    const input = dnsMutationPreviewInputSchema.parse(JSON.parse(op.intent));
    const mutation = parseDNSMutation(JSON.parse(op.mutation!));
    const guard = crypto.randomUUID();
    return [
      this.statement(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=? AND operation_id=? AND revision=? AND owner_id=? AND connection_id=? AND zone_id=? AND name=? AND records=?) THEN 1 ELSE 0 END",
        guard,
        op.node_id,
        input.binding_operation_id,
        input.binding_revision,
        op.owner_id,
        op.connection_id,
        op.zone_id,
        op.name,
        JSON.stringify(mutation.managed),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
    ];
  }
  // Exactly one caller may cross this boundary. Persist BEFORE any provider write.
  // A process crash after this point must use read-only recovery, not submit again.
  async claimSubmission(
    p: Principal,
    id: string,
    revision: number,
    evidence: { authorityFingerprint: string; recordsFingerprint: string },
  ) {
    const op = await this.operation(p, id);
    await this.write(p, "node.dns_operation.submitting", op.node_id, [
      ...this.liveGuard(p, op),
      this.statement(
        `UPDATE dns_operations SET state='submitting',revision=revision+1,updated_at=unixepoch() WHERE id=? AND revision=? AND state='prepared' AND expires_at>unixepoch() AND authority_fingerprint=? AND records_fingerprint=? AND EXISTS(SELECT 1 FROM ${op.kind === "create" ? "node_dns_previews" : "node_dns_mutation_previews"} v WHERE v.node_id=dns_operations.node_id AND v.id=dns_operations.preview_id AND v.expires_at>unixepoch())`,
        id,
        revision,
        evidence.authorityFingerprint,
        evidence.recordsFingerprint,
      ),
      ...this.checkedChange(),
    ]);
    return this.operation(p, id);
  }
  async cancelPrepared(p: Principal, id: string, revision: number) {
    const op = await this.operation(p, id);
    // Cancellation is safe even after node/grant versions change, but still requires
    // live owner/Key authority. Once submission was claimed it cannot release a lock.
    const guard = crypto.randomUUID();
    await this.write(p, "node.dns_operation.cancelled", op.node_id, [
      this.statement(
        `INSERT INTO auth_transaction_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM machines m JOIN dns_connections d ON d.owner_id=m.owner_id WHERE m.id=? AND d.id=? AND m.owner_id=? ${this.access(p, true)}) THEN 1 ELSE 0 END`,
        guard,
        op.machine_id,
        op.connection_id,
        p.id,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      this.statement("DELETE FROM auth_transaction_guards WHERE id=?", guard),
      this.statement(
        "UPDATE dns_operations SET state='cancelled',revision=revision+1,updated_at=unixepoch() WHERE id=? AND revision=? AND state='prepared'",
        id,
        revision,
      ),
      ...this.checkedChange(),
    ]);
  }
  async observe(
    p: Principal,
    id: string,
    revision: number,
    state: "unconfirmed" | "conflict",
    recovery?: Recovery,
  ) {
    const op = await this.operation(p, id);
    if (state !== "unconfirmed" && state !== "conflict")
      throw new AppError("invalid_input", 400, "恢复状态无效。");
    await this.write(p, "node.dns_operation.observed", op.node_id, [
      ...this.liveGuard(p, op, recovery),
      this.statement(
        "UPDATE dns_operations SET state=?,revision=revision+1,updated_at=unixepoch() WHERE id=? AND revision=? AND state IN ('submitting','unconfirmed','conflict')",
        state,
        id,
        revision,
      ),
      ...this.checkedChange(),
    ]);
  }
  // Only the executor may supply records after provider marker + fresh snapshot
  // verification. Compare again against persisted intent; never accept HTTP input.
  async completeConfirmed(
    p: Principal,
    id: string,
    revision: number,
    rawRecords: unknown,
    recovery?: Recovery,
  ) {
    const op = await this.operation(p, id);
    if (op.kind !== "create")
      throw new AppError(
        "revision_conflict",
        409,
        "绑定变更必须使用专用确认流程。",
      );
    const preview = nodeDNSPreviewSchema.parse(JSON.parse(op.preview));
    const records = z
      .array(dnsChangeInputSchema.shape.current.element)
      .min(1)
      .max(32)
      .parse(rawRecords);
    const match = reconcileDNSCreation(
      preview.changes.map((c) => c.after),
      records,
      new Set(records.map((r) => r.id)),
    );
    if (match.state !== "confirmed")
      throw new AppError("revision_conflict", 409, "记录与原始意图不一致。");
    await this.write(p, "node.dns_operation.confirmed", op.node_id, [
      ...this.liveGuard(p, op, recovery),
      this.statement(
        "UPDATE dns_operations SET state='confirmed',revision=revision+1,updated_at=unixepoch() WHERE id=? AND revision=? AND state IN ('submitting','unconfirmed','conflict')",
        id,
        revision,
      ),
      ...this.checkedChange(),
      this.statement(
        "INSERT INTO node_domain_bindings(node_id,operation_id,owner_id,connection_id,zone_id,name,records,revision,created_at) VALUES(?,?,?,?,?,?,?,1,unixepoch())",
        op.node_id,
        id,
        op.owner_id,
        recovery?.connection_id ?? op.connection_id,
        op.zone_id,
        op.name,
        JSON.stringify(match.records),
      ),
    ]);
  }
}
