import {
  apiRelease,
  newer,
  releasePolicySchema,
  type ReleasePolicy,
  type UpstreamRequest,
  type UpstreamBuild,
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

// Production builds and the self-hosted installer are distinct deployment authorities.
export function upstream(env: Bindings) {
  return (
    env.BACKGROUND_RUNNER &&
    !env.SITE_UPDATER &&
    !env.SITE_UPGRADE_HOOK &&
    (env.PP_UPSTREAM_CHANNEL === "stable" ||
      env.PP_UPSTREAM_CHANNEL === "preview")
  );
}

async function upstreamState(env: Bindings) {
  if (!upstream(env)) conflict();
  const { channel, build } = await send<{
    channel?: ReleasePolicy;
    build?: UpstreamBuild;
  }>(env, {
    action: "read",
  });
  const policy = releasePolicySchema.parse(
    channel ?? {
      channel: env.PP_UPSTREAM_CHANNEL,
      mode: "automatic",
      approved: null,
      revision: null,
    },
  );
  return { policy, build };
}
export async function releasePolicy(env: Bindings) {
  return (await upstreamState(env)).policy;
}

export async function requestBuild(
  env: Bindings,
  p: Principal,
  input: UpstreamRequest,
) {
  const { kind, id, hash } = p;
  if (p.role !== "owner" || !upstream(env)) conflict();
  await send(env, { action: "trigger", input, approval: { kind, id, hash } });
  return siteUpgrade(env, p);
}

export async function saveReleasePolicy(
  env: Bindings,
  p: Principal,
  policy: ReleasePolicy,
) {
  if (p.role !== "owner")
    throw new AppError("forbidden", 403, "仅站点所有者可操作。");
  if (
    !upstream(env) ||
    (policy.approved && !newer(policy.approved, apiRelease))
  )
    conflict();
  return send<ReleasePolicy>(env, { action: "channel", policy });
}

// Read-only decision. No release metadata, URLs or commands supplied here are
// trusted by the builder. It independently verifies the tag, CI, lock and live pair.
export async function permitsRelease(
  env: Bindings,
  version: string,
  build?: string,
  deployment?: string,
) {
  const policy = await releasePolicy(env);
  if (
    version.includes("-") &&
    (policy.channel !== "preview" || !/-rc\.[1-9]\d*$/.test(version))
  )
    return false;
  if (!newer(version, apiRelease)) return false;
  if (policy.mode === "automatic" || policy.approved === version) return true;
  if (!build || !deployment) return false;
  return send<boolean>(env, {
    action: "permitted",
    version,
    build,
    deployment,
    revision: policy.revision,
  });
}

export async function siteUpgrade(
  env: Bindings,
  p: Principal,
  confirm?: UpgradePlan,
): Promise<SiteUpgrade> {
  if (p.role !== "owner")
    throw new AppError("forbidden", 403, "仅站点所有者可操作。");
  if (upstream(env)) {
    if (confirm) conflict();
    return {
      status: "upstream",
      current: null,
      receipt: null,
      plan: null,
      upstream: {
        version: apiRelease,
        agent: env.BUNDLED_AGENT_VERSION!,
        ...(await upstreamState(env)),
      },
    };
  }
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
