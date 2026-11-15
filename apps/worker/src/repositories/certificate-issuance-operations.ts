import { z, certificateIssuanceReceiptSchema } from "@palsproxy/contracts";
import {CertificateStageRepository} from "./certificate-stage-access.ts";
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";
import {certificateAccess as machineDNSAccess} from "./certificate-stage-access.ts";
import {certificateOwner,type CertificateActor} from "../domain/certificate-workflow.ts";
import { AppError } from "../services/errors.ts";
export const certificateIssuanceOperationSchema = z.object({
  request_id: z.uuid(),
  state: z.enum(["prepared", "submitted", "issued"]),
  receipt_json: z.string().nullable(),
  created_at: z.number(),
  updated_at: z.number(),
  order_url: z.string(),
});
// Private orchestration record. Certificate material is not a member response.
export class CertificateIssuanceOperationsRepository extends CertificateStageRepository {
  async read(p: CertificateActor, id: string, write = false) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT i.*,o.order_url ${joins} JOIN certificate_orders o ON o.request_id=c.id JOIN certificate_issuance_operations i ON i.request_id=c.id WHERE c.id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, write)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    if (!row)
      throw new AppError("not_found", 404, "签发操作不存在或不可访问。");
    return certificateIssuanceOperationSchema.parse(row);
  }
  async prepare(p: CertificateActor, id: string) {
    await this.write(p, "node.certificate_issuance_prepared", id, [
      this.statement(
        `INSERT INTO certificate_issuance_operations(request_id,state,created_at,updated_at) SELECT c.id,'prepared',unixepoch(),unixepoch() ${joins} JOIN certificate_challenge_operations h ON h.request_id=c.id WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND h.state='authorization_valid' AND ${live} ${machineDNSAccess(p, true)} ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.read(p, id, true);
  }
  async claim(p: CertificateActor, id: string) {
    await this.write(p, "node.certificate_issuance_submitted", id, [
      this.statement(
        `UPDATE certificate_issuance_operations SET state='submitted',updated_at=unixepoch() WHERE request_id=? AND state='prepared' AND request_id IN(SELECT c.id ${joins} JOIN certificate_challenge_operations h ON h.request_id=c.id WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND h.state='authorization_valid' AND ${live} ${machineDNSAccess(p, true)})`,
        id,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
  }
  async authorizeRetry(p: CertificateActor, id: string) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT i.request_id ${joins} JOIN certificate_issuance_operations i ON i.request_id=c.id JOIN certificate_challenge_operations h ON h.request_id=c.id WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND i.state='submitted' AND h.state='authorization_valid' AND ${live} ${machineDNSAccess(p, true)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    if (!rows.at(-1)!.results.length)
      throw new AppError(
        "revision_conflict",
        409,
        "签发任务或当前授权已变化。",
      );
  }
  // Preserve a factual result across in-flight revocation without granting continuation.
  async recordIssued(id: string, raw: unknown) {
    const r = certificateIssuanceReceiptSchema.parse(raw);
    if (r.request_id !== id || r.issuance_state !== "issued" || !r.certificate)
      throw new AppError("revision_conflict", 409, "签发回执尚未确认结果。");
    const c = r.certificate;
    const json = JSON.stringify(r);
    await this.db.batch([
      this.statement(
        `UPDATE certificate_issuance_operations SET state='issued',receipt_json=?,updated_at=CASE WHEN state='issued' THEN updated_at ELSE unixepoch() END WHERE request_id=? AND (state='submitted' OR (state='issued' AND receipt_json=?)) AND EXISTS(SELECT 1 FROM certificate_orders o JOIN certificate_tasks t ON t.id=o.request_id WHERE o.request_id=certificate_issuance_operations.request_id AND o.claim_id=? AND o.issuer_id=? AND o.issuer_origin=? AND o.account_url=? AND o.account_key_sha256=? AND o.csr_sha256=? AND o.order_url=? AND t.machine_id=? AND t.node_id=? AND t.node_revision=? AND t.server_name=?)`,
        json,
        id,
        json,
        r.claim_id,
        r.issuer_id,
        r.issuer_origin,
        r.account_url,
        r.account_key_sha256,
        r.csr_sha256,
        r.order_url,
        c.machine_id,
        c.node_id,
        c.node_revision,
        c.server_name,
      ),
      ...this.guard(),
    ]);
  }
}
