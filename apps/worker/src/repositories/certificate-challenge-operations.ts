import {
  z,
  certificateIssuerDNSReceiptSchema,
  certificateChallengeReceiptSchema,
  certificateAuthorizationReceiptSchema,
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
const schema = z.object({
  request_id: z.uuid(),
  state: z.enum([
    "prepared",
    "submitted",
    "accepted",
    "authorization_valid",
    "authorization_failed",
  ]),
  acceptance_state: z
    .enum(["submitted", "pending", "processing", "valid"])
    .nullable(),
  authorization_receipt_json: z.string().nullable(),
  failure_receipt_json: z.string().nullable(),
  created_at: z.number(),
  updated_at: z.number(),
  receipt_json: z.string(),
});
export class CertificateChallengeOperationsRepository extends CertificateStageRepository {
  async read(p: CertificateActor, id: string, write = false) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT h.*,r.receipt_json ${joins} JOIN certificate_dns_preparations r ON r.request_id=c.id JOIN certificate_challenge_operations h ON h.request_id=c.id WHERE c.id=? AND c.owner_id=? AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id ${machineDNSAccess(p, write)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    const raw = rows.at(-1)!.results[0];
    if (!raw)
      throw new AppError("not_found", 404, "挑战操作不存在或不可访问。");
    return decodeCertificateChallenge(raw);
  }
  async prepare(p: CertificateActor, id: string) {
    await this.write(p, "node.certificate_challenge_prepared", id, [
      this.statement(
        `INSERT INTO certificate_challenge_operations(request_id,state,created_at,updated_at) SELECT c.id,'prepared',unixepoch(),unixepoch() ${joins} JOIN certificate_dns_preparations r ON r.request_id=c.id WHERE c.id=? AND c.owner_id=? AND c.state='csr_ready' AND ${live} ${machineDNSAccess(p, true)} AND (json_extract(r.receipt_json,'$.proof.authorization_state')='valid' OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=c.id AND x.state IN ('present','not_required'))) ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.read(p, id, true);
  }
  async claim(p: CertificateActor, id: string) {
    await this.write(p, "node.certificate_challenge_submitted", id, [
      this.statement(
        `UPDATE certificate_challenge_operations SET state='submitted',acceptance_state='submitted',updated_at=unixepoch() WHERE request_id=? AND state='prepared' AND request_id IN(SELECT c.id ${joins} WHERE c.id=? AND c.owner_id=? AND ${live} ${machineDNSAccess(p, true)}) AND EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=certificate_challenge_operations.request_id AND x.state='present')`,
        id,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
      ...this.guard(),
    ]);
    return this.read(p, id, true);
  }
  async authorizeRetry(p: CertificateActor, id: string) {
    const rows = await this.db.batch([
      ...this.principalGuard(p),
      this.statement(
        `SELECT h.request_id ${joins} JOIN certificate_challenge_operations h ON h.request_id=c.id JOIN certificate_txt_operations x ON x.request_id=c.id WHERE c.id=? AND c.owner_id=? AND h.state='submitted' AND x.state='present' AND ${live} ${machineDNSAccess(p, true)}`,
        id,
        certificateOwner(p),
        ...(p.kind === "key" ? [p.hash] : []),
      ),
    ]);
    if (!rows.at(-1)!.results.length)
      throw new AppError(
        "revision_conflict",
        409,
        "挑战或 TXT 状态、当前授权已变化。",
      );
  }
  private async original(id: string) {
    const row = await this.db
      .prepare(
        "SELECT receipt_json FROM certificate_dns_preparations WHERE request_id=?",
      )
      .bind(id)
      .first<{ receipt_json: string }>();
    if (!row) throw new AppError("not_found", 404, "原 DNS 验证记录不存在。");
    return certificateIssuerDNSReceiptSchema.parse(
      JSON.parse(row.receipt_json),
    );
  }
  private matches(
    original: Awaited<
      ReturnType<CertificateChallengeOperationsRepository["original"]>
    >,
    next: Awaited<
      ReturnType<CertificateChallengeOperationsRepository["original"]>
    >,
  ) {
    for (const key of [
      "request_id",
      "claim_id",
      "issuer_id",
      "issuer_origin",
      "account_url",
      "account_key_sha256",
      "csr_sha256",
      "order_url",
    ] as const)
      if (original[key] !== next[key])
        throw new AppError(
          "revision_conflict",
          409,
          "挑战回执与原订单不一致。",
        );
    for (const key of [
      "request_id",
      "machine_id",
      "node_id",
      "node_revision",
      "server_name",
      "order_url",
      "authorization_url",
    ] as const)
      if (original.proof[key] !== next.proof[key])
        throw new AppError(
          "revision_conflict",
          409,
          "挑战回执与原授权不一致。",
        );
  }
  // Factual receipts survive in-flight revocation but never restore write grants.
  async recordAcceptance(id: string, raw: unknown) {
    const receipt = certificateChallengeReceiptSchema.parse(raw),
      original = await this.original(id);
    this.matches(original, receipt);
    if (JSON.stringify(receipt.proof) !== JSON.stringify(original.proof))
      throw new AppError("revision_conflict", 409, "挑战快照已变化。");
    const rank = ["submitted", "pending", "processing", "valid"].indexOf(
      receipt.acceptance_state,
    );
    await this.db.batch([
      this.statement(
        `UPDATE certificate_challenge_operations SET state=CASE WHEN state IN ('authorization_valid','authorization_failed') THEN state WHEN ?>0 THEN 'accepted' ELSE state END,acceptance_state=CASE WHEN COALESCE(CASE acceptance_state WHEN 'submitted' THEN 0 WHEN 'pending' THEN 1 WHEN 'processing' THEN 2 WHEN 'valid' THEN 3 END,-1)<? THEN ? ELSE acceptance_state END,updated_at=unixepoch() WHERE request_id=? AND state<>'prepared'`,
        rank,
        rank,
        receipt.acceptance_state,
        id,
      ),
      ...this.guard(),
    ]);
  }
  async recordValid(id: string, raw: unknown) {
    const receipt = certificateIssuerDNSReceiptSchema.parse(raw),
      original = await this.original(id);
    this.matches(original, receipt);
    if (receipt.proof.authorization_state !== "valid")
      throw new AppError("revision_conflict", 409, "CA 尚未确认域名授权。");
    const json = JSON.stringify(receipt);
    await this.db.batch([
      this.statement(
        `UPDATE certificate_challenge_operations SET state='authorization_valid',authorization_receipt_json=?,updated_at=CASE WHEN state='authorization_valid' THEN updated_at ELSE unixepoch() END WHERE request_id=? AND state<>'authorization_failed' AND (state<>'authorization_valid' OR authorization_receipt_json=?)`,
        json,
        id,
        json,
      ),
      ...this.guard(),
    ]);
  }
  async recordFailed(id: string, raw: unknown) {
    const receipt = certificateAuthorizationReceiptSchema.parse(raw),
      original = await this.original(id);
    for (const key of [
      "request_id",
      "claim_id",
      "issuer_id",
      "issuer_origin",
      "account_url",
      "account_key_sha256",
      "csr_sha256",
      "order_url",
    ] as const)
      if (original[key] !== receipt[key])
        throw new AppError(
          "revision_conflict",
          409,
          "失败回执与原订单不一致。",
        );
    for (const key of [
      "request_id",
      "machine_id",
      "node_id",
      "node_revision",
      "server_name",
      "order_url",
      "authorization_url",
    ] as const)
      if (original.proof[key] !== receipt.authorization[key])
        throw new AppError(
          "revision_conflict",
          409,
          "失败回执与原授权不一致。",
        );
    if (receipt.authorization.state !== "failed")
      throw new AppError("revision_conflict", 409, "CA 未确认失败终态。");
    const json = JSON.stringify(receipt);
    await this.db.batch([
      this.statement(
        `UPDATE certificate_challenge_operations SET state='authorization_failed',failure_receipt_json=CASE WHEN state='authorization_failed' THEN failure_receipt_json ELSE ? END,updated_at=CASE WHEN state='authorization_failed' THEN updated_at ELSE unixepoch() END WHERE request_id=? AND state IN ('prepared','submitted','accepted','authorization_failed')`,
        json,
        id,
      ),
      ...this.guard(),
    ]);
  }
}

export function decodeCertificateChallenge(raw: unknown) {
  const row = schema.parse(raw);
  return {
    ...row,
    receipt: certificateIssuerDNSReceiptSchema.parse(
      JSON.parse(row.receipt_json),
    ),
  };
}
