import { z, certificateIssuerDNSReceiptSchema } from "@palsproxy/contracts";
import { CertificateStageRepository } from "./certificate-stage-access.ts";
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";
import { certificateAccess as machineDNSAccess } from "./certificate-stage-access.ts";
import {
  certificateTXTRecordSchema,
  matchesCertificateTXT,
} from "../domain/certificate-txt.ts";
import {
  certificateOwner,
  type CertificateActor,
} from "../domain/certificate-workflow.ts";
import { AppError } from "../services/errors.ts";

// Cleanup checks current ownership and DNS write grants but may outlive the
// original node version/task lifetime. It cannot create or continue issuance.
const cleanupLive = `owner.status='active' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id AND d.status='active' AND d.revision=c.connection_revision AND EXISTS(SELECT 1 FROM json_each(d.names) WHERE value=c.server_name) AND NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=c.id AND h.state IN ('submitted','accepted'))`;
const operationSchema = z.object({
  request_id: z.uuid(),
  zone_id: z.string(),
  state: z.enum([
    "prepared",
    "submitting",
    "present",
    "cleanup_submitting",
    "cleaned",
    "not_required",
  ]),
  record_json: z.string().nullable(),
  created_at: z.number(),
  updated_at: z.number(),
  machine_id: z.uuid(),
  node_id: z.uuid(),
  connection_id: z.uuid(),
  connection_revision: z.number(),
  server_name: z.string(),
  receipt_json: z.string(),
});
export class CertificateTXTOperationsRepository extends CertificateStageRepository {
  async operation(p: CertificateActor, id: string, write = false) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT x.*,c.machine_id,c.node_id,c.connection_id,c.connection_revision,c.server_name,r.receipt_json ${joins} JOIN certificate_dns_preparations r ON r.request_id=c.id JOIN certificate_txt_operations x ON x.request_id=c.id WHERE c.id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, write)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const raw = rows.at(-1)!.results[0];
    if (!raw)
      throw new AppError("not_found", 404, "TXT 操作不存在或不可访问。");
    return decodeCertificateTXTOperation(raw);
  }
  async prepare(p: CertificateActor, id: string, zoneId: string) {
    await this.write(p, "node.certificate_txt_prepared", id, [
      this.statement(
        `INSERT INTO certificate_txt_operations(request_id,zone_id,state,created_at,updated_at) SELECT c.id,d.zone_id,'prepared',unixepoch(),unixepoch() ${joins} JOIN certificate_dns_preparations r ON r.request_id=c.id WHERE c.id=? AND c.owner_id=? AND d.zone_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)} AND json_extract(r.receipt_json,'$.proof.authorization_state')='pending' ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_txt_operations.zone_id=excluded.zone_id`,
        id,
        certificateOwner(p),
        zoneId,
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.operation(p, id, true);
  }
  async authorize(p: CertificateActor, id: string, cleanup = false) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT c.id ${joins} JOIN certificate_txt_operations x ON x.request_id=c.id WHERE c.id=? AND c.owner_id=? AND d.zone_id=x.zone_id AND ${cleanup ? cleanupLive : live} ${machineDNSAccess(p, true)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    if (!rows.at(-1)!.results.length)
      throw new AppError(
        "revision_conflict",
        409,
        "TXT 操作授权或节点配置已变化。",
      );
  }
  async claim(p: CertificateActor, id: string, cleanup = false) {
    const before = cleanup ? "present" : "prepared",
      after = cleanup ? "cleanup_submitting" : "submitting";
    await this.write(
      p,
      cleanup
        ? "node.certificate_txt_cleanup_submitted"
        : "node.certificate_txt_submitted",
      id,
      [
        this.statement(
          `UPDATE certificate_txt_operations SET state=?,updated_at=unixepoch() WHERE request_id=? AND state=? AND request_id IN(SELECT c.id ${joins} WHERE c.id=? AND c.owner_id=? AND ${cleanup ? cleanupLive : live} ${machineDNSAccess(p, true)})`,
          after,
          id,
          before,
          id,
          certificateOwner(p),
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        ...this.guard(),
      ],
    );
    await this.authorize(p, id, cleanup);
    return this.operation(p, id, true);
  }
  async notRequired(p: CertificateActor, id: string) {
    await this.write(p, "node.certificate_txt_not_required", id, [
      this.statement(
        `UPDATE certificate_txt_operations SET state='not_required',updated_at=unixepoch() WHERE request_id=? AND state='prepared' AND request_id IN(SELECT c.id ${joins} WHERE c.id=? AND c.owner_id=? AND ${live} ${machineDNSAccess(p, true)})`,
        id,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.operation(p, id, true);
  }
  // Internal provider evidence. Retain factual results after an in-flight revoke;
  // no member-facing route may invoke these methods with arbitrary record inputs.
  async recordPresent(id: string, raw: unknown) {
    const record = certificateTXTRecordSchema.parse(raw);
    const row = await this.db
      .prepare(
        "SELECT receipt_json FROM certificate_dns_preparations WHERE request_id=?",
      )
      .bind(id)
      .first<{ receipt_json: string }>();
    if (!row) throw new AppError("not_found", 404, "TXT 准备记录不存在。");
    const proof = certificateIssuerDNSReceiptSchema.parse(
      JSON.parse(row.receipt_json),
    ).proof;
    if (
      record.type !== "TXT" ||
      record.proxied ||
      record.name !== proof.name ||
      !proof.value ||
      !matchesCertificateTXT(record.content, proof.value)
    )
      throw new AppError("revision_conflict", 409, "TXT 回执与原记录不一致。");
    const json = JSON.stringify(record);
    await this.db.batch([
      this.statement(
        `UPDATE certificate_txt_operations SET state='present',record_json=?,updated_at=CASE WHEN state='submitting' THEN unixepoch() ELSE updated_at END WHERE request_id=? AND (state='submitting' OR (state='present' AND record_json=?))`,
        json,
        id,
        json,
      ),
      ...this.guard(),
    ]);
  }
  async recordCleaned(id: string) {
    await this.db.batch([
      this.statement(
        `UPDATE certificate_txt_operations SET state='cleaned',updated_at=CASE WHEN state='cleanup_submitting' THEN unixepoch() ELSE updated_at END WHERE request_id=? AND state IN ('cleanup_submitting','cleaned')`,
        id,
      ),
      ...this.guard(),
    ]);
  }
}

export function decodeCertificateTXTOperation(raw: unknown) {
  const row = operationSchema.parse(raw);
  return {
    ...row,
    receipt: certificateIssuerDNSReceiptSchema.parse(
      JSON.parse(row.receipt_json),
    ),
    record: row.record_json
      ? certificateTXTRecordSchema.parse(JSON.parse(row.record_json))
      : null,
  };
}
