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

export const upstreamRepo = "Revolution1/palsproxy";
const remote = "https://github.com/" + upstreamRepo + ".git";
const week = 7 * 86400_000;

export function requireAcceptance({
  tag,
  commit,
  release,
  runs,
  jobs,
  rehearsalOnly = false,
  now = Date.now(),
}) {
  function completed(stage, step, after) {
    const run = runs.find((r) => r.display_title === stage + " " + tag);
    const job = jobs.find(
      (j) => j.name === "candidate" && j.run_id === run?.id,
    );
    const end = Date.parse(job?.completed_at);
    if (
      !run ||
      run.event !== "workflow_dispatch" ||
      run.head_sha !== commit ||
      run.status !== "completed" ||
      run.conclusion !== "success" ||
      !Number.isSafeInteger(run.id) ||
      !Number.isSafeInteger(run.run_attempt) ||
      !job ||
      job.run_attempt !== run.run_attempt ||
      job.head_sha !== commit ||
      job.conclusion !== "success" ||
      !job.steps?.some((s) => s.name === step && s.conclusion === "success") ||
      !(
        after <= Date.parse(run.created_at) &&
        Date.parse(run.created_at) <= Date.parse(job.started_at) &&
        Date.parse(job.started_at) <= end &&
        end <= now &&
        now - end <= week
      ) ||
      (stage === "Confirm" &&
        (run.actor?.login !== "Revolution1" || run.run_attempt !== 1))
    )
      throw Error(
        "Missing, failed or expired " + stage + " acceptance for " + tag,
      );
    return end;
  }
  const tested = completed(
    "Rehearse",
    "Rehearse candidate on disposable PostgreSQL",
    Date.parse(release.published_at),
  );
  if (!rehearsalOnly)
    completed(
      "Confirm",
      "Verify owner confirmation and live candidate",
      tested,
    );
}

export function productionHead() {
  return git("ls-remote", "--heads", remote, "refs/heads/production").split(
    "\t",
  )[0];
}

export async function checkCandidate(repo, build, mode) {
  if (repo !== upstreamRepo)
    throw Error("Candidate checks require the upstream repository");
  async function api(path) {
    const route = "repos/" + repo + "/" + path;
    if (!process.env.WORKERS_CI_BRANCH)
      return JSON.parse(
        execFileSync("gh", ["api", route], { encoding: "utf8" }),
      );
    // Public metadata only. Workers Builds needs no GitHub credential.
    const res = await fetch("https://api.github.com/" + route, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error("Cannot verify upstream candidate status");
    return res.json();
  }
  const stable = build.version.split("-")[0],
    commit = build.commit;
  const refs = () =>
    git("ls-remote", "--tags", remote, "refs/tags/v" + stable + "-rc.*");
  const latest = latestCandidate(stable, refs());
  const { tag } = latest;
  if (
    latest.commit !== commit ||
    (mode !== "promote" && mode !== "trial" && tag !== "v" + build.version)
  )
    throw Error("Latest candidate tag must point to this exact commit: " + tag);
  const ci = (
    await api(
      "actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=" +
        commit +
        "&per_page=1",
    )
  ).workflow_runs[0];
  if (
    ci?.conclusion !== "success" ||
    ci.head_sha !== commit ||
    !(await api("actions/runs/" + ci.id + "/jobs?filter=latest")).jobs.some(
      (j) =>
        j.name === "verify" &&
        j.head_sha === commit &&
        j.conclusion === "success",
    )
  )
    throw Error("Missing successful main verify for " + commit);
  if (
    mode !== "promote" &&
    git("ls-remote", "--tags", remote, "refs/tags/v" + stable)
  )
    throw Error("Stable tag already exists. Prepare the next version.");
  if (mode === "publish") return;
  const release = await api("releases/tags/" + tag);
  const bundled =
    mode === "trial" ? release.assets.length > 0 : build.agent_version !== null;
  const expected = bundled ? agentFiles : [];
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
  if (mode === "ci") return;
  const runs = (
    await api(
      "actions/workflows/candidate.yml/runs?event=workflow_dispatch&head_sha=" +
        commit +
        "&per_page=100",
    )
  ).workflow_runs;
  const jobs = [];
  for (const stage of mode === "promote"
    ? ["Rehearse", "Confirm"]
    : ["Rehearse"]) {
    const run = runs.find((r) => r.display_title === stage + " " + tag);
    if (run)
      jobs.push(
        ...(await api("actions/runs/" + run.id + "/jobs?filter=latest")).jobs,
      );
  }
  requireAcceptance({
    tag,
    commit,
    release,
    runs,
    jobs,
    rehearsalOnly: mode !== "promote",
  });
  const current = latestCandidate(stable, refs());
  if (current.tag !== tag || current.commit !== commit)
    throw Error("Candidate changed during verification");
  if (mode === "promote" && productionHead() !== commit)
    throw Error("The approved trial is no longer the production head");
  return tag;
}
