import {
  agentCertificateTasksSchema,
  agentCertificateReceivedSchema,
  agentCertificateReceivedAckSchema,
  agentIssuedCertificateSchema,
  certificateIssuanceReceiptSchema,
} from "@palsproxy/contracts";
import { CircleRepository } from "./circle.ts";
import {
  certificateTaskJoins as joins,
  certificateTaskLive as live,
} from "./certificate-task-access.ts";
import { AppError } from "../services/errors.ts";
// Reads are authorized again in the same transaction that returns the material.
export class AgentIssuedCertificatesRepository extends CircleRepository {
  async received(hash: string, machine: string, id: string, raw: unknown) {
    const input = agentCertificateReceivedSchema.parse(raw);
    if (input.request_id !== id)
      throw new AppError("invalid_input", 400, "证书回执与原任务不一致。");
    try {
      await this.db.batch([
        this.statement(
          `INSERT INTO certificate_receipts(request_id,csr_sha256,fingerprint_sha256,received_at) SELECT c.id,?, ?,unixepoch() ${joins} JOIN certificate_issuance_operations i ON i.request_id=c.id WHERE c.id=? AND c.machine_id=? AND c.state='csr_ready' AND i.state='issued' AND ${live} AND EXISTS(SELECT 1 FROM machine_credentials a WHERE a.token_hash=? AND a.machine_id=c.machine_id AND a.revoked_at IS NULL) AND json_extract(i.receipt_json,'$.certificate.csr_sha256')=? AND json_extract(i.receipt_json,'$.certificate.fingerprint_sha256')=? ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id`,
          input.csr_sha256,
          input.fingerprint_sha256,
          id,
          machine,
          hash,
          input.csr_sha256,
          input.fingerprint_sha256,
        ),
        ...this.guard(),
      ]);
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError(
          "revision_conflict",
          409,
          "原证书或当前接收授权已变化。",
        );
      throw error;
    }
    return agentCertificateReceivedAckSchema.parse({
      ...input,
      state: "received",
    });
  }

  private async query(hash: string, machine: string, id?: string) {
    try {
      const rows = await this.db.batch<Record<string, unknown>>([
        this.statement(
          `SELECT 1 AS ok FROM machine_credentials a JOIN machines m ON m.id=a.machine_id JOIN members owner ON owner.id=m.owner_id WHERE a.token_hash=? AND a.machine_id=? AND a.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active'`,
          hash,
          machine,
        ),
        this.statement(
          `SELECT c.id AS request_id,c.machine_id,c.node_id,c.node_revision,c.server_name,c.csr_sha256 ${id ? ",i.receipt_json" : ""} ${joins} JOIN certificate_issuance_operations i ON i.request_id=c.id WHERE c.machine_id=? AND c.state='csr_ready' AND i.state='issued' AND ${live} ${id ? "AND c.id=?" : ""} ORDER BY c.id LIMIT 101`,
          machine,
          ...(id ? [id] : []),
        ),
      ]);
      if (!rows[0].results.length)
        throw new AppError("authentication_required", 401, "机器凭证已失效。");
      return rows.at(-1)!.results;
    } catch (error) {
      if (String(error).includes("CHECK constraint failed"))
        throw new AppError("authentication_required", 401, "机器凭证已失效。");
      throw error;
    }
  }
  async pending(hash: string, machine: string) {
    const rows = await this.query(hash, machine);
    return agentCertificateTasksSchema.parse({
      machine_id: machine,
      items: rows.map(({ csr_sha256, ...intent }) => intent),
    });
  }
  async read(hash: string, machine: string, id: string) {
    const rows = await this.query(hash, machine, id);
    return issuedCertificateFromRow(rows[0]);
  }
}
export function issuedCertificateFromRow(
  row: Record<string, unknown> | undefined,
) {
  if (!row)
    throw new AppError("not_found", 404, "已签发证书不存在或当前不可领取。");
  const r = certificateIssuanceReceiptSchema.parse(
    JSON.parse(String(row.receipt_json)),
  );
  if (r.issuance_state !== "issued" || !r.certificate)
    throw new AppError("revision_conflict", 409, "签发结果尚未确认。");
  for (const key of [
    "request_id",
    "machine_id",
    "node_id",
    "node_revision",
    "server_name",
    "csr_sha256",
  ] as const)
    if (r.certificate[key] !== row[key])
      throw new AppError(
        "revision_conflict",
        409,
        "签发结果与当前任务不一致。",
      );
  const { order_url, certificate_url, ...certificate } = r.certificate;
  return agentIssuedCertificateSchema.parse(certificate);
}
