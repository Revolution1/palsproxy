import {
  certificateEnvironmentForURL,
  certificateOrderURLSchema as caURL,
  certificateIssuerBindingSchema as pins,
  certificateOrderRecordSchema as snapshot,
  certificateOrderClaimSchema as claim,
} from "@palsproxy/contracts";
import { CertificateStageRepository } from "./certificate-stage-access.ts";
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";
import { certificateAccess as machineDNSAccess } from "./certificate-stage-access.ts";
import {
  certificateOwner,
  type CertificateActor,
} from "../domain/certificate-workflow.ts";
import { AppError } from "../services/errors.ts";

const fields = `o.request_id,o.issuer_origin,o.issuer_id,o.account_url,o.account_key_sha256,o.csr_sha256,o.state,o.order_url,o.created_at,o.updated_at,CASE WHEN ${live} AND c.state='csr_ready' AND o.issuer_origin IS NOT NULL AND o.issuer_id IS NOT NULL THEN 1 ELSE 0 END AS authorization_current`;

// Internal repository only. No machine credential or public route authorizes
// issuer work. Runtime integration must separately authenticate the executor.
export class CertificateOrdersRepository extends CertificateStageRepository {
  async read(p: CertificateActor, id: string, write = false) {
    const rows = await this.db.batch<Record<string, unknown>>([
      ...this.principalGuard(p),
      this.statement(
        `SELECT ${fields} ${joins} JOIN certificate_orders o ON o.request_id=c.id WHERE c.id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, write)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    if (!row)
      throw new AppError("not_found", 404, "证书订单不存在或不可访问。");
    return snapshot.parse({
      ...row,
      authorization_current: !!row.authorization_current,
    });
  }
  async prepare(p: CertificateActor, id: string, raw: unknown) {
    const parsed = pins.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "证书账户绑定无效。");
    const input = parsed.data;
    await this.write(p, "node.certificate_order_prepared", id, [
      ...this.issuerGuard(p, input),
      this.statement(
        `INSERT INTO certificate_orders(request_id,account_url,account_key_sha256,issuer_origin,issuer_id,csr_sha256,state,created_at,updated_at)
   SELECT c.id,?,?,?,?,c.csr_sha256,'prepared',unixepoch(),unixepoch() ${joins} WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND c.environment=? AND ${live} ${machineDNSAccess(p, true)}
   ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id,issuer_origin=COALESCE(certificate_orders.issuer_origin,excluded.issuer_origin),issuer_id=COALESCE(certificate_orders.issuer_id,excluded.issuer_id) WHERE certificate_orders.account_url=excluded.account_url AND certificate_orders.account_key_sha256=excluded.account_key_sha256 AND certificate_orders.csr_sha256=excluded.csr_sha256 AND ((certificate_orders.issuer_origin=excluded.issuer_origin AND certificate_orders.issuer_id=excluded.issuer_id) OR (certificate_orders.state='prepared' AND certificate_orders.issuer_origin IS NULL AND certificate_orders.issuer_id IS NULL))`,
        input.account_url,
        input.account_key_sha256,
        input.issuer_origin,
        input.issuer_id,
        id,
        certificateOwner(p),
        certificateEnvironmentForURL(input.account_url),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.read(p, id, true);
  }
  // Successful return alone permits the caller's one external create attempt.
  // Even the same caller cannot obtain a second claim after a lost response.
  async claim(p: CertificateActor, id: string) {
    const claimId = crypto.randomUUID();
    await this.write(p, "node.certificate_order_submitted", id, [
      this.statement(
        `UPDATE certificate_orders SET state='submitted',claim_id=?,updated_at=unixepoch() WHERE state='prepared' AND issuer_origin IS NOT NULL AND issuer_id IS NOT NULL AND request_id IN(SELECT c.id ${joins} WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)})`,
        claimId,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT c.id AS request_id,c.machine_id,c.node_id,c.node_revision,c.server_name,c.csr_pem,c.csr_sha256,o.claim_id,o.issuer_origin,o.issuer_id,o.account_url,o.account_key_sha256 ${joins} JOIN certificate_orders o ON o.request_id=c.id WHERE c.id=? AND o.claim_id=? AND c.owner_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)}`,
        id,
        claimId,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    if (!row)
      throw new AppError("revision_conflict", 409, "证书任务或授权已变化。");
    return claim.parse(row);
  }
  // Internal transport payload only; never return its CSR/claim to a member.
  async originalClaim(p: CertificateActor, id: string, write = false) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT c.id AS request_id,c.machine_id,c.node_id,c.node_revision,c.server_name,c.csr_pem,c.csr_sha256,o.claim_id,o.issuer_origin,o.issuer_id,o.account_url,o.account_key_sha256 ${joins} JOIN certificate_orders o ON o.request_id=c.id WHERE c.id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id AND o.state<>'prepared' AND o.issuer_origin IS NOT NULL AND o.issuer_id IS NOT NULL ${write ? `AND c.state='csr_ready' AND ${live}` : ""} ${machineDNSAccess(p, write)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const row = rows.at(-1)!.results[0];
    if (!row)
      throw new AppError(
        "revision_conflict",
        409,
        "原签发绑定或当前授权不可用。",
      );
    return claim.parse(row);
  }
  // A factual receipt may arrive after revocation. It must still be recorded,
  // but conveys no authority to continue DNS or finalization. The secret claim
  // is internal-only and must not be included in member reads or audit metadata.
  async recordCreated(id: string, claimId: string, rawURL: unknown) {
    const parsed = caURL.safeParse(rawURL);
    if (!parsed.success || !claim.shape.claim_id.safeParse(claimId).success)
      throw new AppError("invalid_input", 400, "证书订单回执无效。");
    try {
      await this.db.batch([
        this.statement(
          `UPDATE certificate_orders SET state='order_known',order_url=?,updated_at=CASE WHEN state='submitted' THEN unixepoch() ELSE updated_at END WHERE request_id=? AND claim_id=? AND EXISTS(SELECT 1 FROM certificate_tasks t WHERE t.id=certificate_orders.request_id AND t.environment=?) AND (state='submitted' OR (state='order_known' AND order_url=?))`,
          parsed.data,
          id,
          claimId,
          certificateEnvironmentForURL(parsed.data),
          parsed.data,
        ),
        ...this.guard(),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "证书订单回执与原提交不一致。",
        );
      throw error;
    }
  }
}
