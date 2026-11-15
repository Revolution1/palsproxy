import { z } from "@palsproxy/contracts";
import { seal, unseal } from "../crypto/secrets.ts";
import type { Bindings } from "../types.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";

const schema = z
  .object({
    revision: z.number().int().positive(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    expires_at: z.number().int().positive(),
  })
  .strict();
const purpose = (p: Principal, id: string, historyId: string) =>
  JSON.stringify(["subscription-restore", p.id, p.kind, p.hash, id, historyId]);
export async function issueRestoreConfirmation(
  env: Bindings,
  p: Principal,
  id: string,
  historyId: string,
  revision: number,
  fingerprint: string,
) {
  const expires_at = Date.now() + 5 * 60_000;
  return {
    preview_token: await seal(
      env.DATA_ENCRYPTION_KEY,
      JSON.stringify({ revision, fingerprint, expires_at }),
      purpose(p, id, historyId),
    ),
    expires_at: new Date(expires_at).toISOString(),
  };
}
export async function readRestoreConfirmation(
  env: Bindings,
  p: Principal,
  id: string,
  historyId: string,
  token: string,
) {
  try {
    const value = schema.parse(
      JSON.parse(
        await unseal(env.DATA_ENCRYPTION_KEY, token, purpose(p, id, historyId)),
      ),
    );
    if (value.expires_at <= Date.now()) throw new Error("expired");
    return value;
  } catch (error) {
    if (error instanceof AppError && error.code === "encryption_not_configured")
      throw error;
    throw new AppError(
      "revision_conflict",
      409,
      "恢复预览已失效，请重新对比并确认。",
    );
  }
}
