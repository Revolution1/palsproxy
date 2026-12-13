import type { Bindings } from "../types.ts";
import { randomToken } from "./auth.ts";
import { digest } from "./setup.ts";
import { seal, unseal } from "../crypto/secrets.ts";
import { AppError } from "./errors.ts";

function purpose(subscriptionId: string, linkId: string) {
  return JSON.stringify(
    linkId === "default"
      ? ["subscription-link", subscriptionId]
      : ["subscription-link", subscriptionId, linkId],
  );
}

export async function createSubscriptionToken(
  env: Bindings,
  subscriptionId: string,
  linkId = "default",
) {
  const raw = "ps_" + randomToken();
  return {
    hash: await digest(raw),
    sealed: await seal(
      env.DATA_ENCRYPTION_KEY,
      raw,
      purpose(subscriptionId, linkId),
    ),
  };
}

export async function readSubscriptionToken(
  env: Bindings,
  subscriptionId: string,
  linkId: string,
  row: { token_hash: string; sealed_token: string },
) {
  if (row.sealed_token === "")
    throw new AppError("subscription_link_reset_required", 409, "此链接已撤销，请重置后使用。");
  const token = await unseal(
    env.DATA_ENCRYPTION_KEY,
    row.sealed_token,
    purpose(subscriptionId, linkId),
  );
  if (
    !/^ps_[a-f0-9]{64}$/.test(token) ||
    (await digest(token)) !== row.token_hash
  )
    throw new AppError("encrypted_data_unavailable", 503, "订阅链接无法读取。");
  return token;
}
