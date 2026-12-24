import {
  apiRelease,
  workerApproval,
  workerUpdateURL,
  recommendationsSchema,
  recommendationsURL,
  recommendedDeployment,
  samePair,
  upgradeSourceSchema,
  upgradePlanSchema,
  type UpgradeReceipt,
  type SiteUpgrade,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
export async function verifiedSource(env: Bindings) {
  if (!env.ASSETS || !env.PP_VERSION?.id) return null;
  const read = async (path: string) => {
    const r = await env.ASSETS!.fetch(
      new Request(new URL(path, env.APP_ORIGIN)),
    );
    if (!r.ok) throw Error();
    return r.json();
  };
  const [panel, agent] = await Promise.all([
    read("/release.json"),
    read("/downloads/agent/release.json"),
  ]);
  if (
    panel.dirty !== false ||
    panel.channel !== "stable" ||
    agent.channel !== "stable" ||
    panel.version !== apiRelease ||
    agent.version !== env.BUNDLED_AGENT_VERSION ||
    agent.version !== panel.agent_version ||
    agent.commit !== panel.agent_commit
  )
    return null;
  return (
    upgradeSourceSchema.safeParse({
      worker_version: env.PP_VERSION.id,
      tool_commit: panel.deployment_commit,
      deployment_sha256: panel.deployment_sha256,
      panel: { version: panel.version, commit: panel.commit },
      agent: { version: agent.version, commit: agent.commit },
    }).data ?? null
  );
}

export function deployHook(value?: string) {
  return /^https:\/\/api\.cloudflare\.com\/client\/v4\/workers\/builds\/deploy_hooks\/[a-zA-Z0-9_-]+$/.test(
    value ?? "",
  );
}

export function enabled(env: Bindings) {
  return (
    env.DATABASE_PROVIDER === "postgres" &&
    env.PG_IDENTITY_RPC &&
    env.BACKGROUND_RUNNER &&
    (env.SITE_UPDATER
      ? !env.SITE_UPGRADE_HOOK
      : deployHook(env.SITE_UPGRADE_HOOK)) &&
    /^[0-9a-f]{64}$/.test(env.SITE_UPGRADE_TOKEN ?? "")
  );
}

export async function inspectUpgrade(
  env: Bindings,
  receipt: UpgradeReceipt | null,
): Promise<SiteUpgrade> {
  const result: SiteUpgrade = {
    current: null,
    status: "manual",
    receipt,
    plan: null,
  };
  try {
    const current = (result.current = await verifiedSource(env));
    if (receipt && ["running", "unknown"].includes(receipt.state))
      result.status = "busy";
    else if (env.DATABASE_PROVIDER !== "postgres") result.manual_reason = "d1";
    else if (!current) result.manual_reason = "unlocked";
    else if (!enabled(env)) result.manual_reason = "configuration";
    else {
      const res = await fetch(recommendationsURL, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw Error();
      const data = recommendationsSchema.parse(await res.json());
      const target = recommendedDeployment(data);
      if (target && samePair(current, target)) result.status = "current";
      else if (
        target?.site_upgrade_from?.some((source) =>
          samePair(source, current),
        ) &&
        data.deployments.some(
          (d) =>
            d.deployment_sha256 === current.deployment_sha256 &&
            samePair(current, d),
        ) &&
        (target.agent.commit === current.agent.commit ||
          env.AGENT_ROLLOUT_ENABLED === "true")
      ) {
        let worker_sha256;
        if (env.SITE_UPDATER) {
          const gate = await fetch(workerUpdateURL, {
            redirect: "manual",
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          });
          if (!gate.ok) throw Error();
          const approval = workerApproval(data, current, await gate.json());
          if (!approval) {
            result.manual_reason = "path";
            return result;
          }
          worker_sha256 = approval.sha256;
        }
        result.plan = upgradePlanSchema.parse({
          ...(worker_sha256 ? { worker_sha256 } : {}),
          source: current,
          previous: receipt?.id ?? null,
          target: {
            panel: target.panel,
            agent: target.agent,
            deployment_commit: target.deployment_commit,
            deployment_sha256: target.deployment_sha256,
          },
        });
        result.status = "ready";
        result.patch_eligible =
          !env.SITE_UPDATER &&
          !!target.automatic_patch_from?.some((source) =>
            samePair(source, current),
          );
      } else
        result.manual_reason =
          target &&
          target.agent.commit !== current.agent.commit &&
          env.AGENT_ROLLOUT_ENABLED !== "true"
            ? "agent"
            : "path";
    }
  } catch {
    result.status = "unavailable";
  }
  return result;
}
