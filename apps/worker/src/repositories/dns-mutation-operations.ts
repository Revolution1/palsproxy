import { dnsOperationRecoverySchema, z } from "@palsproxy/contracts";
import { DNSOperationsRepository } from "./dns-operations.ts";
import { DNSMutationPreviewsRepository } from "./dns-mutation-previews.ts";
import { dnsMutationPreviewInputSchema } from "../domain/dns-mutation-preview.ts";
import { dnsChangeInputSchema } from "../domain/dns-change-plan.ts";
import {
  parseDNSMutation,
  reconcileDNSMutation,
} from "../domain/dns-mutation-recovery.ts";
import { AppError } from "../services/errors.ts";
import type { Principal } from "../services/principal.ts";
export class DNSMutationOperationsRepository extends DNSOperationsRepository {
  async prepareMutation(
    p: Principal,
    machine: string,
    node: string,
    previewId: string,
    operationId: string = crypto.randomUUID(),
    expectedAction?: "update" | "delete",
  ) {
    this.caller(p);
    z.uuid().parse(previewId);
    z.uuid().parse(operationId);
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT v.* FROM node_dns_mutation_previews v JOIN node_instances n ON n.id=v.node_id JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.id=v.connection_id WHERE m.id=? AND n.id=? AND m.owner_id=? AND d.owner_id=m.owner_id AND v.id=? ${this.access(p, true)}`,
        machine,
        node,
        p.id,
        previewId,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const raw = rows.at(-1)!.results[0] as
      | {
          preview: string;
          intent: string;
          authority_fingerprint: string | null;
          records_fingerprint: string | null;
          expires_at: number;
        }
      | undefined;
    if (!raw)
      throw new AppError("not_found", 404, "变更预览不存在或不可访问。");
    const preview = JSON.parse(raw.preview);
    const stored = JSON.parse(raw.intent),
      input = dnsMutationPreviewInputSchema.parse(stored.input);
    if (
      (expectedAction !== undefined && input.action !== expectedAction) ||
      preview.state !== "changes" ||
      !raw.authority_fingerprint ||
      !raw.records_fingerprint ||
      !stored.mutation
    )
      throw new AppError("revision_conflict", 409, "预览不能执行。");
    const mutation = parseDNSMutation(stored.mutation);
    const binding = await new DNSMutationPreviewsRepository(this.db).context(
      p,
      machine,
      node,
      input,
    );
    if (
      mutation.name !== binding.name ||
      JSON.stringify(mutation.managed) !== binding.records
    )
      throw new AppError("revision_conflict", 409, "绑定快照已改变。");
    const now = Math.floor(Date.now() / 1000);
    await this.write(p, "node.dns_operation.prepared", node, [
      this.statement(
        `INSERT INTO dns_operations(id,node_id,machine_id,owner_id,connection_id,connection_revision,node_revision,preview_id,zone_id,name,preview,intent,authority_fingerprint,records_fingerprint,expires_at,state,revision,created_at,updated_at,kind,mutation)
      SELECT ?,n.id,m.id,m.owner_id,d.id,d.revision,?,?,d.zone_id,?,?,?,?,?,?,'prepared',1,?,?,?,? ${this.query(p, true)}
      AND ?>unixepoch() AND EXISTS(SELECT 1 FROM node_dns_mutation_previews v WHERE v.node_id=n.id AND v.id=? AND v.preview=? AND v.intent=? AND v.expires_at>unixepoch())
      AND EXISTS(SELECT 1 FROM node_domain_bindings b WHERE b.node_id=n.id AND b.operation_id=? AND b.revision=? AND b.owner_id=m.owner_id AND b.connection_id=d.id AND b.zone_id=d.zone_id AND b.name=? AND b.records=? AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=b.name))`,
        operationId,
        input.node_revision,
        previewId,
        mutation.name,
        raw.preview,
        JSON.stringify(input),
        raw.authority_fingerprint,
        raw.records_fingerprint,
        raw.expires_at,
        now,
        now,
        input.action,
        JSON.stringify(mutation),
        ...this.values(p, machine, node, input),
        raw.expires_at,
        previewId,
        raw.preview,
        raw.intent,
        input.binding_operation_id,
        input.binding_revision,
        mutation.name,
        binding.records,
      ),
      ...this.checkedChange(),
    ]);
    return this.operation(p, operationId);
  }
  // Trusted executor output only. Recheck the stored intent before one atomic commit.
  async completeMutation(
    p: Principal,
    id: string,
    revision: number,
    rawRecords: unknown,
    recovery?: z.infer<typeof dnsOperationRecoverySchema>,
  ) {
    const op = await this.operation(p, id);
    if (op.kind === "create" || !op.mutation)
      throw new AppError("revision_conflict", 409, "不是绑定变更操作。");
    const input = dnsMutationPreviewInputSchema.parse(JSON.parse(op.intent));
    const mutation = parseDNSMutation(JSON.parse(op.mutation));
    const records = z
      .array(dnsChangeInputSchema.shape.current.element)
      .max(32)
      .parse(rawRecords);
    const owned = new Set(mutation.managed.map((r) => r.id));
    const result = reconcileDNSMutation(
      mutation,
      records,
      new Set(records.filter((r) => !owned.has(r.id)).map((r) => r.id)),
    );
    if (
      result.state !== "confirmed" ||
      input.action !== op.kind ||
      (op.kind === "delete"
        ? result.records.length !== 0
        : result.records.length === 0)
    )
      throw new AppError(
        "revision_conflict",
        409,
        "核对结果与变更意图不一致。",
      );
    await this.write(p, "node.dns_operation.confirmed", op.node_id, [
      ...this.liveGuard(p, op, recovery),
      this.statement(
        "UPDATE dns_operations SET state='confirmed',revision=revision+1,updated_at=unixepoch() WHERE id=? AND revision=? AND state IN ('submitting','unconfirmed','conflict')",
        id,
        revision,
      ),
      ...this.checkedChange(),
      this.statement(
        "INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason) SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,unixepoch(),? FROM node_domain_bindings WHERE node_id=?",
        op.kind === "delete" ? "deleted" : "updated",
        op.node_id,
      ),
      ...this.checkedChange(),
      op.kind === "delete"
        ? this.statement(
            "DELETE FROM node_domain_bindings WHERE node_id=?",
            op.node_id,
          )
        : this.statement(
            "UPDATE node_domain_bindings SET operation_id=?,connection_id=?,records=?,revision=revision+1,created_at=unixepoch() WHERE node_id=?",
            op.id,
            recovery?.connection_id ?? op.connection_id,
            JSON.stringify(result.records),
            op.node_id,
          ),
      ...this.checkedChange(),
    ]);
    return this.operation(p, id);
  }
}
