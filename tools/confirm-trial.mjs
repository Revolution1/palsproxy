import {
  checkCandidate,
  productionHead,
  upstreamRepo,
} from "./candidate-gate.mjs";
import { git, panelVersion } from "./release.mts";
import { lockedTarget, lockPath } from "./deployment.mjs";
import { trialTarget } from "./site-trial.mjs";
import { checkDeploymentTarget } from "./worker-settings.mjs";
import { readFileSync } from "node:fs";

export function requireOwner(env, tag, commit) {
  if (
    env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    env.GITHUB_REPOSITORY !== upstreamRepo ||
    env.GITHUB_REF !== "refs/tags/" + tag ||
    env.GITHUB_SHA !== commit ||
    env.GITHUB_ACTOR !== "Revolution1" ||
    env.GITHUB_TRIGGERING_ACTOR !== env.GITHUB_ACTOR ||
    env.GITHUB_RUN_ATTEMPT !== "1" ||
    env.RC_CONFIRM !== tag
  )
    throw Error(
      "The repository owner must explicitly confirm this candidate tag in a new run",
    );
}

export async function verifyServingTrial(target, origin, request = fetch) {
  try {
    if (!origin?.startsWith("https://") || new URL(origin).origin !== origin)
      throw Error();
    const { panel } = await checkDeploymentTarget(
      origin,
      target.lock,
      request,
      undefined,
      target.info,
    );
    if (
      panel.channel !== "preview" ||
      panel.commit !== target.info.commit ||
      panel.version !== target.info.version ||
      panel.agent_commit !== target.info.agent_commit
    )
      throw Error();
    const status = await request(new URL("/api/v1/system/status", origin), {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!status.ok || (await status.json()).initialized !== true) throw Error();
  } catch {
    throw Error(
      "Check PP_TRIAL_ORIGIN and the deployed candidate, API, Agent and site status",
    );
  }
}

if (import.meta.main) {
  const commit = git("rev-parse", "HEAD");
  const tag = process.env.GITHUB_REF_NAME;
  requireOwner(process.env, tag, commit);
  const target = trialTarget(
    lockedTarget(readFileSync(lockPath), false),
    tag,
    panelVersion,
  );
  if (
    productionHead() !== commit ||
    (await checkCandidate(
      upstreamRepo,
      { version: panelVersion, commit },
      "trial",
    )) !== tag
  )
    throw Error("Expected the latest rehearsed candidate on production");
  await verifyServingTrial(target, process.env.PP_TRIAL_ORIGIN);
  console.log("Confirmed personal trial", tag, commit);
}
