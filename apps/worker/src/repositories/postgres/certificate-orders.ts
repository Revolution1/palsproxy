import {
  z,
  certificateEnvironmentForURL,
  certificateOrderURLSchema,
  certificateIssuerBindingSchema,
  certificateOrderRecordSchema,
  certificateOrderClaimSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { CertificateOrdersRepository } from "../certificate-orders.ts";
import { AppError } from "../../services/errors.ts";
export class PgCertificateOrders {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action:
      | "certificate_order_read"
      | "certificate_order_prepare"
      | "certificate_order_claim"
      | "certificate_order_original"
      | "certificate_order_record",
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
                "SELECT certificate_orders_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), requestId ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const detail = error as { rpcCode?: string; sqlstate?: string };
      if (["23505", "23514"].includes(detail.rpcCode ?? detail.sqlstate ?? ""))
        throw new AppError("revision_conflict", 409, "证书订单或授权已变化。");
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
        "证书订单或授权已变化。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "证书订单响应无效。",
      );
    return result.data.data;
  }
  read: CertificateOrdersRepository["read"] = async (
    principal,
    id,
    write = false,
  ) =>
    this.call(
      "certificate_order_read",
      { principal, id, write },
      certificateOrderRecordSchema,
      principal.request_id,
    );
  prepare: CertificateOrdersRepository["prepare"] = async (
    principal,
    id,
    raw,
  ) => {
    const parsed = certificateIssuerBindingSchema.safeParse(raw);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "证书账户绑定无效。");
    return this.call(
      "certificate_order_prepare",
      {
        principal,
        id,
        binding: parsed.data,
        environment: certificateEnvironmentForURL(parsed.data.account_url),
      },
      certificateOrderRecordSchema,
      principal.request_id,
    );
  };
  claim: CertificateOrdersRepository["claim"] = async (principal, id) =>
    this.call(
      "certificate_order_claim",
      { principal, id, claim_id: crypto.randomUUID() },
      certificateOrderClaimSchema,
      principal.request_id,
    );
  originalClaim: CertificateOrdersRepository["originalClaim"] = async (
    principal,
    id,
    write = false,
  ) =>
    this.call(
      "certificate_order_original",
      { principal, id, write },
      certificateOrderClaimSchema,
      principal.request_id,
    );
  recordCreated: CertificateOrdersRepository["recordCreated"] = async (
    id,
    claim_id,
    raw,
  ) => {
    const parsed = certificateOrderURLSchema.safeParse(raw);
    if (!parsed.success || !z.uuid().safeParse(claim_id).success)
      throw new AppError("invalid_input", 400, "证书订单回执无效。");
    await this.call(
      "certificate_order_record",
      {
        id,
        claim_id,
        url: parsed.data,
        environment: certificateEnvironmentForURL(parsed.data),
      },
      z.null(),
    );
  };
}
