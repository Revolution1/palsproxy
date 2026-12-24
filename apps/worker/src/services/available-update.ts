import {
  apiRelease,
  canUpgrade,
  newer,
  recommendationsSchema,
  recommendationsURL,
  recommendedDeployment,
  releaseVersionSchema,
  samePair,
  type AvailableUpdate,
  type UpstreamRequest,
  type ReleasePolicy,
} from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AppError } from "./errors.ts";
import type { Principal } from "./principal.ts";
import { releasePolicy, upstream, requestBuild } from "./site-upgrade.ts";
import { deployHook, verifiedSource } from "./upgrade-plan.ts";

const releases =
  "https://api.github.com/repos/Revolution1/palsproxy/releases?per_page=30";

// Latest points to the accepted deployment and can lag a published panel.
// Only the version is used here. Never accept links or assets from release metadata.
export function publishedPanel(
  rows: unknown,
  current: string,
  channel: ReleasePolicy["channel"],
) {
  if (!Array.isArray(rows) || !rows.length) throw Error("Missing releases");
  let best: string | null = null;
  for (const row of rows) {
    if (
      row?.draft !== false ||
      typeof row.tag_name !== "string" ||
      !row.tag_name.startsWith("v")
    )
      continue;
    const version = releaseVersionSchema.safeParse(row.tag_name.slice(1)).data;
    if (!version || row.prerelease !== version.includes("-")) continue;
    if (
      row.prerelease &&
      (channel !== "preview" || !/-rc\.[1-9]\d*$/.test(version))
    )
      continue;
    if (newer(version, best ?? current)) best = version;
  }
  return best;
}

async function fetchPublic(url: string, fresh = false) {
  const options = {
    headers: {
      "User-Agent": "PalsProxy-Update-Check",
      Accept: "application/json",
    },
    redirect: "manual" as const,
    signal: AbortSignal.timeout(6000),
    ...(fresh
      ? { cache: "no-store" as const }
      : {
          cf: {
            cacheEverything: true,
            cacheTtlByStatus: { "200": 300, "400-599": -1 },
          },
        }),
  };
  const response = await fetch(url, options);
  if (!response.ok) throw Error("Update check failed");
  return response;
}

async function readPublic(url: string, fresh = false) {
  return (await fetchPublic(url, fresh)).json();
}

async function discoverPanel(channel: ReleasePolicy["channel"], fresh = false) {
  let best: string | null = null;
  // Bound Worker subrequests. An incomplete scan cannot establish the latest version.
  for (let page = 1; page <= 12; page++) {
    const response = await fetchPublic(releases + "&page=" + page, fresh);
    const rows = await response.json();
    best = publishedPanel(rows, best ?? apiRelease, channel) ?? best;
    // Use the relation only. Never send a request to a URL supplied by the response.
    if (!/\brel="next"/i.test(response.headers.get("link") ?? "")) return best;
  }
  throw Error("Incomplete release list");
}

// A deploy hook always builds the tip of its configured branch. A Release alone
// is not deployable. Pin the discovered production commit again at confirmation.
async function productionTarget(version: string, fresh: boolean) {
  const tip = async (ref: string) => {
    const list = await readPublic(
      "https://api.github.com/repos/Revolution1/palsproxy/commits?per_page=1&sha=" +
        ref,
      fresh,
    );
    const sha = Array.isArray(list) && list[0]?.sha;
    if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha))
      throw Error("Missing ref");
    return sha;
  };
  const [head, tag] = await Promise.all([
    tip("production"),
    tip("v" + version),
  ]);
  if (version.includes("-")) return head === tag ? head : null;
  const base =
    "https://raw.githubusercontent.com/Revolution1/palsproxy/" + head + "/";
  const [lock, pkg] = await Promise.all([
    readPublic(base + "pp.lock.json", fresh) as Promise<{
      panel?: { version: string; commit: string };
    }>,
    readPublic(base + "package.json", fresh) as Promise<{ version: string }>,
  ]);
  return pkg.version === version &&
    lock.panel?.version === version &&
    lock.panel.commit === tag
    ? head
    : null;
}

export async function startUpstreamBuild(
  env: Bindings,
  p: Principal,
  input: UpstreamRequest,
) {
  if (p.role !== "owner")
    throw new AppError("forbidden", 403, "仅站点所有者可操作。");
  if (!upstream(env) || !deployHook(env.PP_UPSTREAM_DEPLOY_HOOK))
    throw new AppError("revision_conflict", 409, "站点未启用上游构建。");
  const policy = await releasePolicy(env);
  if (policy.mode !== "manual" || policy.revision !== input.revision)
    throw new AppError("revision_conflict", 409, "升级设置已变化。");
  let deployment;
  try {
    const version = await discoverPanel(policy.channel, true);
    if (version === input.version)
      deployment = await productionTarget(version, true);
  } catch {
    throw new AppError(
      "storage_unavailable",
      503,
      "无法核对生产版本，请稍后重试。",
    );
  }
  if (deployment !== input.deployment)
    throw new AppError("revision_conflict", 409, "生产版本已变化。");
  return requestBuild(env, p, input);
}

export async function availableUpdate(
  env: Bindings,
  p: Principal,
): Promise<AvailableUpdate> {
  if (p.role !== "owner")
    throw new AppError("forbidden", 403, "仅站点所有者可操作。");
  try {
    if (upstream(env)) {
      const { channel, mode } = await releasePolicy(env);
      const version = await discoverPanel(channel);
      return {
        source: "upstream",
        current: apiRelease,
        channel,
        version,
        ...(version &&
        mode === "manual" &&
        deployHook(env.PP_UPSTREAM_DEPLOY_HOOK)
          ? { deployment: await productionTarget(version, false) }
          : {}),
      };
    }
    const current = await verifiedSource(env);
    if (!current) return { source: "unverified" };
    const data = recommendationsSchema.parse(
      await readPublic(recommendationsURL),
    );
    const target = recommendedDeployment(data);
    const withdrawn = data.deployments.find(
      (d) => d.withdrawn && samePair(d, current),
    )?.withdrawn;
    const status = !target
      ? "paused"
      : samePair(current, target)
        ? "current"
        : !canUpgrade(current, target, target)
          ? "review"
          : target.panel.commit === current.panel.commit
            ? "agentUpdate"
            : "upgrade";
    return {
      source: "recommended",
      status,
      withdrawn,
      target: target ? { panel: target.panel, agent: target.agent } : null,
    };
  } catch {
    return { source: "unavailable" };
  }
}
