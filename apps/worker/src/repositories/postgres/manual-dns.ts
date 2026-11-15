import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { Receipt } from "../../services/idempotency.ts";
import { authStore } from "../identity.ts";
import { databaseConfig } from "../../database/config.ts";
import { AppError } from "../../services/errors.ts";
import { manualDNSActions } from "../../adapters/manual-dns-actions.ts";

export class PgManualDNS {
  readonly env: Bindings;
  readonly principal: Principal;
  receipt?: Receipt;
  protected receiptCategory = "operation";
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.principal = p;
  }
  protected async call<T>(
    action: (typeof manualDNSActions)[number],
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = {
      ...input,
      principal: p,
      receipt: this.receipt,
      audit_id: crypto.randomUUID(),
    };
    let raw: unknown;
    try {
      if (this.env.PG_IDENTITY_RPC)
        raw = await this.env.PG_IDENTITY_RPC.call(
          action,
          payload,
          z.unknown(),
          p.request_id,
        );
      else if (this.env.PG)
        raw = await this.env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT manual_dns_v1($1,$2::jsonb,$3) AS result",
                [action, JSON.stringify(payload), p.request_id ?? null],
              )
            )?.result,
        );
      else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    } catch (error) {
      const d = error as { rpcCode?: string; sqlstate?: string };
      if (["23505", "23514"].includes(d.rpcCode ?? d.sqlstate ?? ""))
        throw new AppError("revision_conflict", 409, "DNS状态或授权已改变。");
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
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "forbidden"
          ? 403
          : error.data.error === "not_found"
            ? 404
            : error.data.error === "invalid_input"
              ? 400
              : 409,
        "DNS状态或授权已改变。",
      );
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "DNS响应无效。");
    return parsed.data.data;
  }
  limit(key: string, now: number, window: number, maximum: number) {
    return authStore(this.env).limit(key, now, window, maximum);
  }
  async cleanReceipts(_now: number) {
    await this.call(
      "manual_dns_clean_receipts",
      this.principal,
      { limit: databaseConfig(this.env).limits.retention_batch_rows },
      z.null(),
    );
  }
  readReceipt(p: Principal, id: string) {
    return this.call(
      "manual_dns_receipt",
      p,
      { id, category: this.receiptCategory },
      z
        .object({
          id: z.string(),
          request_hash: z.string(),
          resource_kind: z.string(),
          resource_id: z.string(),
          response_json: z.string().nullable(),
          response_sealed: z.string().nullable(),
          created_at: z.number(),
          expires_at: z.number(),
          available: z.number(),
        })
        .nullable(),
    ) as Promise<(Receipt & { available: number }) | null>;
  }
}
