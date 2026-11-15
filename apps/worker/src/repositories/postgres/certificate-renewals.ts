import { certificateRenewalResponseSchema, z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { CertificateRenewalsRepository } from "../certificate-renewals.ts";
import { certificateRenewalAt } from "../../domain/certificate-renewal.ts";
import { AppError } from "../../services/errors.ts";

export class PgCertificateRenewals {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action:
      | "certificate_renewal_read"
      | "certificate_renewal_certificate"
      | "certificate_renewal_configure"
      | "certificate_renewal_due"
      | "certificate_renewal_dispatch",
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(action, input, z.unknown());
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT certificate_renewals_v1($1,$2::jsonb) AS result",
                [action, JSON.stringify(input)],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const detail = error as { rpcCode?: string; sqlstate?: string };
      if (["23505", "23514"].includes(detail.rpcCode ?? detail.sqlstate ?? ""))
        throw new AppError("revision_conflict", 409, "续签策略或授权已变化。");
      throw error;
    }
    const failure = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
        ]),
      })
      .safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "not_found"
            ? 404
            : code === "invalid_input"
              ? 400
              : 409,
        "续签策略或授权已变化。",
      );
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "续签策略响应无效。",
      );
    return parsed.data.data;
  }
  readPolicy: CertificateRenewalsRepository["readPolicy"] = (
    principal,
    machine,
    node,
    write = false,
  ) =>
    this.call(
      "certificate_renewal_read",
      { principal, machine, node, write },
      certificateRenewalResponseSchema,
    );
  configure: CertificateRenewalsRepository["configure"] = async (
    principal,
    machine,
    node,
    input,
    binding,
  ) => {
    let next: number | null = null;
    if (input.enabled) {
      const cert = await this.call(
        "certificate_renewal_certificate",
        { principal, machine, node, input },
        z.object({ start: z.string(), end: z.string() }),
      );
      next = certificateRenewalAt(cert.start, cert.end);
    }
    await this.call(
      "certificate_renewal_configure",
      {
        principal,
        machine,
        node,
        input,
        binding,
        next,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
  due: CertificateRenewalsRepository["due"] = (limit = 5) =>
    this.call(
      "certificate_renewal_due",
      { limit },
      z.array(z.object({ node_id: z.string(), revision: z.number().int() })),
    );
  dispatch: CertificateRenewalsRepository["dispatch"] = async (
    node,
    revision,
    binding,
  ) => {
    await this.call(
      "certificate_renewal_dispatch",
      {
        node,
        revision,
        binding,
        id: crypto.randomUUID(),
        audit_id: crypto.randomUUID(),
      },
      z.null(),
    );
  };
}
