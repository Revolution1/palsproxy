import { z, certificateIssuerDNSReceiptSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { CertificateDNSPreparationsRepository } from "../certificate-dns-preparations.ts";
import {
  decodeCertificateTXTOperation,
  type CertificateTXTOperationsRepository,
} from "../certificate-txt-operations.ts";
import {
  certificateTXTRecordSchema,
  matchesCertificateTXT,
} from "../../domain/certificate-txt.ts";
import { AppError } from "../../services/errors.ts";
const actions = [
  "certificate_dns_read",
  "certificate_dns_prepare",
  "certificate_txt_operation",
  "certificate_txt_prepare",
  "certificate_txt_authorize",
  "certificate_txt_claim",
  "certificate_txt_not_required",
  "certificate_txt_proof",
  "certificate_txt_present",
  "certificate_txt_cleaned",
] as const;
const preparation = z.object({
  receipt: certificateIssuerDNSReceiptSchema,
  created_at: z.number(),
});
export class PgCertificateDNSPreparations {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: (typeof actions)[number],
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    requestId?: string,
  ): Promise<T> {
    const payload = { ...input, audit_id: crypto.randomUUID() };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(
          action,
          payload,
          z.unknown(),
          requestId,
        );
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT certificate_dns_steps_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), requestId ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const detail = error as { rpcCode?: string; sqlstate?: string };
      if (["23505", "23514"].includes(detail.rpcCode ?? detail.sqlstate ?? ""))
        throw new AppError(
          "revision_conflict",
          409,
          "DNS 验证信息与原任务不一致。",
        );
      throw error;
    }
    const error = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
        ]),
      })
      .safeParse(raw);
    if (error.success) {
      const code = error.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "not_found"
            ? 404
            : code === "invalid_input"
              ? 400
              : 409,
        "证书 DNS 状态或授权已变化。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "证书 DNS 响应无效。",
      );
    return parsed.data.data;
  }
  read: CertificateDNSPreparationsRepository["read"] = async (principal, id) =>
    this.call(
      "certificate_dns_read",
      { principal, id },
      preparation.nullable(),
      principal.request_id,
    );
  prepare: CertificateDNSPreparationsRepository["prepare"] = async (
    principal,
    id,
    raw,
  ) => {
    const parsed = certificateIssuerDNSReceiptSchema.safeParse(raw);
    if (!parsed.success || parsed.data.request_id !== id)
      throw new AppError(
        "invalid_input",
        400,
        "DNS 验证信息与证书任务不一致。",
      );
    return this.call(
      "certificate_dns_prepare",
      { principal, id, receipt: JSON.stringify(parsed.data) },
      preparation,
      principal.request_id,
    );
  };
}
export class PgCertificateTXT {
  readonly dns: PgCertificateDNSPreparations;
  constructor(env: Bindings) {
    this.dns = new PgCertificateDNSPreparations(env);
  }
  operation: CertificateTXTOperationsRepository["operation"] = async (
    principal,
    id,
    write = false,
  ) =>
    decodeCertificateTXTOperation(
      await this.dns.call(
        "certificate_txt_operation",
        { principal, id, write },
        z.unknown(),
        principal.request_id,
      ),
    );
  prepare: CertificateTXTOperationsRepository["prepare"] = async (
    principal,
    id,
    zone_id,
  ) =>
    decodeCertificateTXTOperation(
      await this.dns.call(
        "certificate_txt_prepare",
        { principal, id, zone_id },
        z.unknown(),
        principal.request_id,
      ),
    );
  authorize: CertificateTXTOperationsRepository["authorize"] = async (
    principal,
    id,
    cleanup = false,
  ) => {
    await this.dns.call(
      "certificate_txt_authorize",
      { principal, id, cleanup },
      z.null(),
      principal.request_id,
    );
  };
  claim: CertificateTXTOperationsRepository["claim"] = async (
    principal,
    id,
    cleanup = false,
  ) =>
    decodeCertificateTXTOperation(
      await this.dns.call(
        "certificate_txt_claim",
        { principal, id, cleanup },
        z.unknown(),
        principal.request_id,
      ),
    );
  notRequired: CertificateTXTOperationsRepository["notRequired"] = async (
    principal,
    id,
  ) =>
    decodeCertificateTXTOperation(
      await this.dns.call(
        "certificate_txt_not_required",
        { principal, id },
        z.unknown(),
        principal.request_id,
      ),
    );
  recordPresent: CertificateTXTOperationsRepository["recordPresent"] = async (
    id,
    raw,
  ) => {
    const record = certificateTXTRecordSchema.parse(raw);
    const { proof } = await this.dns.call(
      "certificate_txt_proof",
      { id },
      certificateIssuerDNSReceiptSchema,
    );
    if (
      record.type !== "TXT" ||
      record.proxied ||
      record.name !== proof.name ||
      !proof.value ||
      !matchesCertificateTXT(record.content, proof.value)
    )
      throw new AppError("revision_conflict", 409, "TXT 回执与原记录不一致。");
    await this.dns.call(
      "certificate_txt_present",
      { id, record: JSON.stringify(record) },
      z.null(),
    );
  };
  recordCleaned: CertificateTXTOperationsRepository["recordCleaned"] = async (
    id,
  ) => {
    await this.dns.call("certificate_txt_cleaned", { id }, z.null());
  };
}
