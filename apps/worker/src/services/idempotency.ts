import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import type { CircleRepository } from "../repositories/circle.ts";
import { seal, unseal, secretDigest } from "../crypto/secrets.ts";
import { digest } from "./setup.ts";
import { nowSeconds } from "./auth.ts";
import { AppError } from "./errors.ts";
export type ReceiptKind =
 "notice" |
  "dns_binding" | "dns_operation" | "dns_connection" | "dns_connection_revocation" | "group" | "api_key" | "invitation" | "source" | "subscription" | "machine" | "machine_enrollment" | "node" | "recipe" | "subscription_link" | "subscription_restore" | "subscription_generation";
export type Receipt = {
  id: string;
  request_hash: string;
  resource_kind: ReceiptKind;
  resource_id: string;
  response_json: string | null;
  response_sealed: string | null;
  created_at: number;
  expires_at: number;
};
export type PrepareReceipt = (
  response: unknown,
  kind: ReceiptKind,
  resourceId: string,
) => Promise<void>;
export async function idempotent<T>(
  env: Bindings,
  repo: Pick<CircleRepository,"receipt"|"readReceipt"|"cleanReceipts">,
  p: Principal,
  operation: string,
  key: string | undefined,
  input: unknown,
  execute: (prepare: PrepareReceipt) => Promise<T>,
): Promise<T> {
  if (!key || !/^[A-Za-z0-9_-]{16,128}$/.test(key))
    throw new AppError("idempotency_key_required", 400, "请提供幂等请求标识。");
  const id = await digest(
    JSON.stringify([p.id, p.kind, p.hash, operation, key]),
  );
  const request_hash =
    (operation.includes("/dns-connections") || operation === "POST /sources" || operation.startsWith("POST /sources/") || operation.startsWith("POST /recipes"))
      ? await secretDigest(env.DATA_ENCRYPTION_KEY, JSON.stringify(input))
      : await digest(JSON.stringify(input));
  const replay = async (): Promise<{ value: T } | null> => {
    const row = await repo.readReceipt(p, id);
    if (!row) return null;
    if (row.request_hash !== request_hash)
      throw new AppError(
        "idempotency_conflict",
        409,
        "同一请求标识不能用于不同内容。",
      );
    if (row.expires_at <= nowSeconds())
      throw new AppError(
        "idempotency_expired",
        409,
        "重试记录已过期，请先检查资源列表。",
      );
    if (!row.available)
      throw new AppError(
        "idempotency_unavailable",
        409,
        "原结果已撤销、使用或失效。",
      );
    return { value: await decodeReceipt(env, row) as T };
  };
  await repo.cleanReceipts(nowSeconds());
  const previous = await replay();
  if (previous) return previous.value;
  try {
    return await execute(async (response, kind, resourceId) => {
      const r: Receipt = {
        id,
        request_hash,
        resource_kind: kind,
        resource_id: resourceId,
        response_json: null,
        response_sealed: null,
        created_at: nowSeconds(),
        expires_at: nowSeconds() + 86400,
      };
      if (kind === "group" || kind === "source" || (kind === "subscription" && (operation.endsWith("/credentials/reset")||operation.endsWith("/quota-adjustments"))))
        r.response_json = JSON.stringify(response);
      else
        r.response_sealed = await seal(
          env.DATA_ENCRYPTION_KEY,
          JSON.stringify(response),
          receiptPurpose(r),
        );
      repo.receipt = r;
    });
  } catch (error) {
    // A concurrent winner committed the receipt in the same transaction as its resource.
    if (error instanceof AppError && error.status === 409) {
      const winner = await replay();
      if (winner) return winner.value;
    }
    throw error;
  } finally {
    repo.receipt = undefined;
  }
}

const receiptPurpose = (r: Receipt) =>
    JSON.stringify([
      "receipt",
      r.id,
      r.request_hash,
      r.resource_kind,
      r.resource_id,
    ]);

export async function decodeReceipt(env: Bindings, row: Receipt): Promise<unknown> {
  const value = row.response_sealed ? await unseal(env.DATA_ENCRYPTION_KEY, row.response_sealed, receiptPurpose(row)) : row.response_json;
  if (value === null) throw new AppError("idempotency_unavailable", 409, "原结果已失效。");
  return JSON.parse(value);
}
