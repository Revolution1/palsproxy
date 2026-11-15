import {
  z,
  certificateChallengeReceiptSchema,
  certificateIssuerDNSReceiptSchema,
  certificateAuthorizationReceiptSchema,
  certificateIssuanceReceiptSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import {
  decodeCertificateChallenge,
  type CertificateChallengeOperationsRepository,
} from "../certificate-challenge-operations.ts";
import {
  certificateIssuanceOperationSchema,
  type CertificateIssuanceOperationsRepository,
} from "../certificate-issuance-operations.ts";
import { AppError } from "../../services/errors.ts";
const actions = [
  "certificate_challenge_read",
  "certificate_challenge_prepare",
  "certificate_challenge_claim",
  "certificate_challenge_retry",
  "certificate_challenge_acceptance",
  "certificate_challenge_valid",
  "certificate_challenge_failed",
  "certificate_issuance_read",
  "certificate_issuance_prepare",
  "certificate_issuance_claim",
  "certificate_issuance_retry",
  "certificate_issuance_record",
] as const;
export class PgCertificateChallenge {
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
                "SELECT certificate_finalization_v1($1,$2::jsonb,$3) AS result",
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
          "签发状态与原任务不一致。",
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
        "签发状态或授权已变化。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "签发状态响应无效。",
      );
    return parsed.data.data;
  }
  read: CertificateChallengeOperationsRepository["read"] = async (
    principal,
    id,
    write = false,
  ) =>
    decodeCertificateChallenge(
      await this.call(
        "certificate_challenge_read",
        { principal, id, write },
        z.unknown(),
        principal.request_id,
      ),
    );
  prepare: CertificateChallengeOperationsRepository["prepare"] = async (
    principal,
    id,
  ) =>
    decodeCertificateChallenge(
      await this.call(
        "certificate_challenge_prepare",
        { principal, id },
        z.unknown(),
        principal.request_id,
      ),
    );
  claim: CertificateChallengeOperationsRepository["claim"] = async (
    principal,
    id,
  ) =>
    decodeCertificateChallenge(
      await this.call(
        "certificate_challenge_claim",
        { principal, id },
        z.unknown(),
        principal.request_id,
      ),
    );
  authorizeRetry: CertificateChallengeOperationsRepository["authorizeRetry"] =
    async (principal, id) => {
      await this.call(
        "certificate_challenge_retry",
        { principal, id },
        z.null(),
        principal.request_id,
      );
    };
  recordAcceptance: CertificateChallengeOperationsRepository["recordAcceptance"] =
    async (id, raw) => {
      await this.call(
        "certificate_challenge_acceptance",
        {
          id,
          receipt: JSON.stringify(certificateChallengeReceiptSchema.parse(raw)),
        },
        z.null(),
      );
    };
  recordValid: CertificateChallengeOperationsRepository["recordValid"] = async (
    id,
    raw,
  ) => {
    await this.call(
      "certificate_challenge_valid",
      {
        id,
        receipt: JSON.stringify(certificateIssuerDNSReceiptSchema.parse(raw)),
      },
      z.null(),
    );
  };
  recordFailed: CertificateChallengeOperationsRepository["recordFailed"] =
    async (id, raw) => {
      await this.call(
        "certificate_challenge_failed",
        {
          id,
          receipt: JSON.stringify(
            certificateAuthorizationReceiptSchema.parse(raw),
          ),
        },
        z.null(),
      );
    };
}
export class PgCertificateIssuance {
  readonly transport: PgCertificateChallenge;
  constructor(env: Bindings) {
    this.transport = new PgCertificateChallenge(env);
  }
  read: CertificateIssuanceOperationsRepository["read"] = async (
    principal,
    id,
    write = false,
  ) =>
    this.transport.call(
      "certificate_issuance_read",
      { principal, id, write },
      certificateIssuanceOperationSchema,
      principal.request_id,
    );
  prepare: CertificateIssuanceOperationsRepository["prepare"] = async (
    principal,
    id,
  ) =>
    this.transport.call(
      "certificate_issuance_prepare",
      { principal, id },
      certificateIssuanceOperationSchema,
      principal.request_id,
    );
  claim: CertificateIssuanceOperationsRepository["claim"] = async (
    principal,
    id,
  ) => {
    await this.transport.call(
      "certificate_issuance_claim",
      { principal, id },
      z.null(),
      principal.request_id,
    );
  };
  authorizeRetry: CertificateIssuanceOperationsRepository["authorizeRetry"] =
    async (principal, id) => {
      await this.transport.call(
        "certificate_issuance_retry",
        { principal, id },
        z.null(),
        principal.request_id,
      );
    };
  recordIssued: CertificateIssuanceOperationsRepository["recordIssued"] =
    async (id, raw) => {
      const receipt = certificateIssuanceReceiptSchema.parse(raw);
      if (
        receipt.request_id !== id ||
        receipt.issuance_state !== "issued" ||
        !receipt.certificate
      )
        throw new AppError("revision_conflict", 409, "签发回执尚未确认结果。");
      await this.transport.call(
        "certificate_issuance_record",
        { id, receipt: JSON.stringify(receipt) },
        z.null(),
      );
    };
}
