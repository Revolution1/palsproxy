import { join } from "node:path";
import { buildEventSchema } from "../packages/contracts/src/site-upgrade.ts";
import { newer } from "../packages/contracts/src/release.ts";
import { candidateVersion } from "./candidate.mts";
import {
  checkCandidate,
  productionHead,
  upstreamRepo,
} from "./candidate-gate.mjs";
import { git, panelVersion, root } from "./release.mts";
import { deployment } from "./deployment.mjs";

// Only the opted-in upstream Workers Builds branch can serve a trial.
// The committed lock continues to identify the previous stable pair.
export function trialTarget(target, tag, version) {
  if (!target || target.custom || !newer(version, target.lock.panel.version))
    throw Error("A trial requires a newer panel and the upstream stable lock");
  const commit = target.info.deployment_commit;
  return {
    ...target,
    trial: tag,
    info: {
      ...target.info,
      version: candidateVersion(tag, version),
      commit,
      channel: "preview",
    },
    base: join(root, "work", "trial-" + commit + "-" + tag),
  };
}

export function personalBuild(env = process.env) {
  return (
    env.WORKERS_CI_BRANCH === "production" &&
    env.INSTANCE_BRANCH === "production"
  );
}

// There is no live endpoint on a first stable install. An exact rebuild
// may change instance settings without changing either release.
export async function checkUpstreamRelease(
  revision,
  release,
  checkLive,
  decide,
) {
  if (revision === undefined) {
    if (release.channel !== "stable")
      throw Error("Trial requires an existing connected site");
    return true;
  }
  const { panel } = await checkLive();
  if (
    [
      "channel",
      "version",
      "commit",
      "deployment_sha256",
      "agent_version",
      "agent_commit",
    ].every((key) => release[key] && panel[key] === release[key])
  )
    return true;
  return decide();
}

// The previous Worker selects the channel. Only the first build without
// policy support may import the old opt-in. Never fall back on HTTP errors.
export async function followsRelease(
  origin,
  info,
  previous,
  legacy,
  request = fetch,
  build = process.env.WORKERS_CI_BUILD_UUID,
) {
  if (!previous) return info.channel === "stable" || legacy === "true";
  if (!["preview", "stable"].includes(previous))
    throw Error("Invalid upstream channel");
  const url = new URL("/api/internal/release-allowed", origin);
  url.searchParams.set("version", info.version);
  const res = await request(url, {
    ...(build && info.deployment_commit
      ? {
          headers: {
            "PalsProxy-Build": build,
            "PalsProxy-Deployment": info.deployment_commit,
          },
        }
      : {}),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (res.ok) {
    const data = await res.json();
    if (typeof data?.allowed === "boolean") return data.allowed;
  }
  throw Error("Cannot verify the site release policy");
}

export function verifyProductionBuild(commit, env, checkout, remote) {
  if (!personalBuild(env)) throw Error("Expected personal production branch");
  if (checkout !== commit || remote !== commit)
    throw Error(
      "Trial checkout must match the current upstream production head",
    );
  // A branch hook may have no push SHA. Keep the build identity mandatory
  // in that case, and never ignore a contradictory commit.
  if (env.WORKERS_CI_COMMIT_SHA) {
    if (env.WORKERS_CI_COMMIT_SHA !== commit)
      throw Error("Workers Builds commit differs from the trial checkout");
  } else if (
    !buildEventSchema.shape.build.safeParse(env.WORKERS_CI_BUILD_UUID).success
  ) {
    throw Error("Trial without a push SHA requires a Workers Builds UUID");
  }
}

export async function verifyTrial(target, preview) {
  const commit = target.info.deployment_commit;
  if (!preview)
    verifyProductionBuild(
      commit,
      process.env,
      git("rev-parse", "HEAD"),
      productionHead(),
    );
  const tag = await checkCandidate(
    upstreamRepo,
    { version: panelVersion, commit },
    "trial",
  );
  if (target.trial && target.trial !== tag) throw Error("Candidate changed");
  return tag;
}

export async function buildTarget(explicit, preview = false) {
  const target = deployment(explicit);
  const expected = process.env.PP_PREFLIGHT_RC_TAG;
  if (expected && (!explicit || !preview || process.env.WORKERS_CI_BRANCH))
    throw Error("Trial preflight is offline only");
  if (
    !expected &&
    (!personalBuild() ||
      target?.custom ||
      target?.lock.panel.version === panelVersion)
  )
    return target;
  if (!target || target.custom || git("status", "--porcelain"))
    throw Error("Expected clean upstream deployment checkout");
  const tag = await verifyTrial(target, preview);
  if (expected && tag !== expected) throw Error("Wrong trial tag");
  return trialTarget(target, tag, panelVersion);
}
