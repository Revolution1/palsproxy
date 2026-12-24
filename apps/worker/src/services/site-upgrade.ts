import {
  type BuildEvent,
  type SiteUpgrade,
  type UpgradePlan,
  type UpgradeReceipt,
  type PatchPolicy,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { enabled, inspectUpgrade, verifiedSource } from "./upgrade-plan.ts";
import type { Principal } from "./principal.ts";
import { AppError } from "./errors.ts";
import { upgradeURL } from "../adapters/site-upgrade.ts";
import { digest } from "./setup.ts";

function conflict(): never {
  throw new AppError("revision_conflict", 409, "升级计划已变化，请重新检查。");
}
async function send<T = UpgradeReceipt | null>(env: Bindings, message: object) {
  const ns = env.BACKGROUND_RUNNER!;
  const response = await ns
    .get(ns.idFromName("site-upgrade"))
    .fetch(upgradeURL, { method: "POST", body: JSON.stringify(message) });
  if (response.status === 409) conflict();
  if (!response.ok)
    throw new AppError("storage_unavailable", 503, "升级回执不可用。");
  return response.json<T>();
}

export async function siteUpgrade(
  env: Bindings,
  p: Principal,
  confirm?: UpgradePlan,
): Promise<SiteUpgrade> {
  if (p.role !== "owner")
    throw new AppError("forbidden", 403, "仅站点所有者可操作。");
  let { receipt, policy } = env.BACKGROUND_RUNNER
    ? await send<{ receipt: UpgradeReceipt | null; policy: PatchPolicy }>(env, {
        action: "read",
      })
    : { receipt: null, policy: null };
  if (
    !confirm &&
    receipt?.state === "unknown" &&
    receipt.plan.worker_sha256 &&
    env.SITE_UPDATER &&
    Date.now() - receipt.updated_at >= 90000
  ) {
    try {
      const res = await env.SITE_UPDATER.fetch(
        new Request("https://updater.internal/inspect", {
          method: "POST",
          body: JSON.stringify({ id: receipt.id, plan: receipt.plan }),
          signal: AbortSignal.timeout(15000),
        }),
      );
      if (res.ok)
        receipt = (
          await send<{ receipt: UpgradeReceipt }>(env, { action: "read" })
        ).receipt;
    } catch {
      /* Keep the existing lock while traffic cannot be proven. */
    }
  }
  const result = await inspectUpgrade(env, receipt);
  if (
    policy &&
    ((!env.SITE_UPDATER && enabled(env) && result.current) ||
      policy.hour_utc !== null)
  )
    result.patch_policy = policy;
  if (!confirm) return result;
  if (!result.plan || JSON.stringify(result.plan) !== JSON.stringify(confirm))
    conflict();
  const { id, hash, kind } = p;
  const started = await send(env, {
    action: "start",
    plan: result.plan,
    approval: { id, hash, kind },
  });
  return { ...result, status: "busy", receipt: started, plan: null };
}

export async function reportBuild(
  env: Bindings,
  authorization: string | undefined,
  event: BuildEvent,
) {
  if (
    !enabled(env) ||
    !authorization ||
    (await digest(authorization)) !==
      (await digest("Bearer " + env.SITE_UPGRADE_TOKEN))
  )
    throw new AppError("forbidden", 403, "构建凭据无效。");
  if (
    ["failed", "switching", "succeeded"].includes(event.action) &&
    (!event.worker_version || env.PP_VERSION?.id !== event.worker_version)
  )
    conflict();
  const receipt = await send(env, { action: "event", event });
  return { receipt, worker_version: env.PP_VERSION?.id };
}

export async function savePatchPolicy(
  env: Bindings,
  p: Principal,
  policy: PatchPolicy,
) {
  if (p.role !== "owner")
    throw new AppError("forbidden", 403, "仅站点所有者可操作。");
  if (
    !env.BACKGROUND_RUNNER ||
    (policy.hour_utc !== null &&
      (env.SITE_UPDATER || !enabled(env) || !(await verifiedSource(env))))
  )
    conflict();
  return send<PatchPolicy>(env, { action: "policy", policy, owner: p.id });
}
