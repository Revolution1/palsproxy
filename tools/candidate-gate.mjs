import { execFileSync } from "node:child_process";
import { candidateVersion } from "./candidate.mts";
import { git, agentFiles } from "./release.mts";

export function latestCandidate(stable, refs) {
  const prefix = "refs/tags/v" + stable + "-rc.";
  const candidates = new Map();
  for (const line of refs.split("\n")) {
    const [sha, ref] = line.split("\t");
    if (!ref?.startsWith(prefix)) continue;
    const tag = ref.slice(10).replace(/\^\{\}$/, "");
    candidateVersion(tag, stable);
    if (!/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid candidate reference");
    if (ref.endsWith("^{}") || !candidates.has(tag)) candidates.set(tag, sha);
  }
  const tag = [...candidates.keys()]
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
    .at(-1);
  if (!tag) throw Error("No release candidate for v" + stable);
  return { tag, commit: candidates.get(tag) };
}

export function requireAcceptance({
  tag,
  commit,
  release,
  runs,
  jobs,
  now = Date.now(),
}) {
  const run = runs.find((row) => row.display_title === tag);
  const job = jobs.find((row) => row.name === "accept");
  const completed = Date.parse(job?.completed_at);
  if (
    !run ||
    run.event !== "workflow_dispatch" ||
    run.head_sha !== commit ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    !Number.isSafeInteger(run.id) ||
    !Number.isSafeInteger(run.run_attempt) ||
    !job ||
    job.run_id !== run.id ||
    job.run_attempt !== run.run_attempt ||
    job.head_sha !== commit ||
    job.conclusion !== "success" ||
    !job.steps?.some(
      (s) =>
        s.name === "Verify isolated upgrade paths" &&
        s.conclusion === "success",
    ) ||
    !(
      Date.parse(release.published_at) <= Date.parse(job.started_at) &&
      Date.parse(job.started_at) <= completed &&
      completed <= now &&
      now - completed <= 7 * 86400_000
    )
  )
    throw Error("Missing, failed or expired cloud acceptance for " + tag);
}

export function checkCandidate(repo, build, mode) {
  const api = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", "repos/" + repo + "/" + path], {
        encoding: "utf8",
      }),
    );
  const stable = build.version.split("-")[0],
    commit = build.commit;
  const refs = () =>
    git("ls-remote", "--tags", "origin", "refs/tags/v" + stable + "-rc.*");
  const latest = latestCandidate(stable, refs());
  const { tag } = latest;
  if (
    latest.commit !== commit ||
    (mode !== "promote" && tag !== "v" + build.version)
  )
    throw Error("Latest candidate tag must point to this exact commit: " + tag);
  const ci = api(
    "actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=" +
      commit +
      "&per_page=1",
  ).workflow_runs[0];
  if (
    ci?.conclusion !== "success" ||
    ci.head_sha !== commit ||
    !api("actions/runs/" + ci.id + "/jobs?filter=latest").jobs.some(
      (j) =>
        j.name === "verify" &&
        j.head_sha === commit &&
        j.conclusion === "success",
    )
  )
    throw Error("Missing successful main verify for " + commit);
  if (mode === "publish") {
    if (git("ls-remote", "--tags", "origin", "refs/tags/v" + stable))
      throw Error("Stable tag already exists. Prepare the next version.");
    return;
  }
  const release = api("releases/tags/" + tag);
  const expected = build.agent_version === null ? [] : agentFiles;
  if (
    release.tag_name !== tag ||
    release.prerelease !== true ||
    release.draft !== false ||
    !release.body?.split(/\r?\n/).includes(commit) ||
    release.assets.length !== expected.length ||
    !expected.every((name) =>
      release.assets.some((a) => a.name === name && a.state === "uploaded"),
    )
  )
    throw Error("Expected a matching published GitHub prerelease: " + tag);
  if (mode === "accept") return;
  const runs = api(
    "actions/workflows/candidate.yml/runs?event=workflow_dispatch&head_sha=" +
      commit +
      "&per_page=100",
  ).workflow_runs;
  const run = runs.find((r) => r.display_title === tag);
  const jobs = run
    ? api("actions/runs/" + run.id + "/jobs?filter=latest").jobs
    : [];
  requireAcceptance({ tag, commit, release, runs, jobs });
  const current = latestCandidate(stable, refs());
  if (current.tag !== tag || current.commit !== commit)
    throw Error("Candidate changed during promotion");
  console.log("Verified cloud acceptance for " + tag + " at " + commit);
}
