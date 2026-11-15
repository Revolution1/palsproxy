import { certificateIssuerDNSReceiptSchema } from "@palsproxy/contracts";
import {CertificateStageRepository} from "./certificate-stage-access.ts";
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";
import {certificateAccess as machineDNSAccess} from "./certificate-stage-access.ts";
import {certificateOwner,type CertificateActor} from "../domain/certificate-workflow.ts";
import { AppError } from "../services/errors.ts";

// Private immutable preparation; never a public DNS token or mutation permission.
export class CertificateDNSPreparationsRepository extends CertificateStageRepository {
  async read(p: CertificateActor, id: string) {
    const rows = await this.db.batch<Record<string, unknown>>([
      ...this.principalGuard(p),
      this.statement(
        `SELECT r.receipt_json,r.created_at ${joins} JOIN certificate_dns_preparations r ON r.request_id=c.id WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    return row
      ? {
          receipt: certificateIssuerDNSReceiptSchema.parse(
            JSON.parse(String(row.receipt_json)),
          ),
          created_at: Number(row.created_at),
        }
      : null;
  }
  async prepare(p: CertificateActor, id: string, raw: unknown) {
    const parsed = certificateIssuerDNSReceiptSchema.safeParse(raw);
    if (!parsed.success || parsed.data.request_id !== id)
      throw new AppError(
        "invalid_input",
        400,
        "DNS 验证信息与证书任务不一致。",
      );
    // Canonical schema serialization makes exact retries independent of input key order.
    const receipt = JSON.stringify(parsed.data);
    try {
      await this.write(p, "node.certificate_dns_prepared", id, [
        this.statement(
          `INSERT INTO certificate_dns_preparations(request_id,receipt_json,created_at)
        SELECT c.id,?,unixepoch() ${joins} WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)}
        ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_dns_preparations.receipt_json=excluded.receipt_json`,
          receipt,
          id,
          certificateOwner(p),
          ...(p.kind === "key" ? [p.hash] : []),
        ),
        ...this.guard(),
      ]);
    } catch (error) {
      if (
        String(error).includes(
          "certificate DNS preparation requires original order",
        )
      )
        throw new AppError(
          "revision_conflict",
          409,
          "DNS 验证信息与原订单不一致。",
        );
      throw error;
    }
    const result = await this.read(p, id);
    if (!result)
      throw new AppError(
        "revision_conflict",
        409,
        "证书任务或 DNS 授权已变化。",
      );
    return result;
  }
}
