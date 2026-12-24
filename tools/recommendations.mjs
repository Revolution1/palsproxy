import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  canUpgrade,
  recommendationsSchema,
  samePair,
} from "../packages/contracts/src/recommendations.ts";
import { git, root } from "./release.mts";
import { parseLock } from "./deployment.mjs";

export const file = "pp.recommended.json";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function readRecommendations(bytes = readFileSync(file)) {
  return recommendationsSchema.parse(JSON.parse(bytes));
}

// Read the upstream ref, never a modified record from the site checkout.
export function upstreamRecommendations() {
  git(
    "fetch",
    "--no-tags",
    "https://github.com/Revolution1/palsproxy.git",
    "refs/heads/main",
  );
  return readRecommendations(git("show", "FETCH_HEAD:" + file));
}
export function describeDeployment({ commit, bytes }) {
  const { panel, agent, from } = parseLock(bytes);
  return {
    deployment_commit: commit,
    deployment_sha256: digest(bytes),
    panel,
    agent,
    from,
    verified_from: [],
  };
}

export function verifySnapshot(record, bytes) {
  const lock = parseLock(bytes);
  if (
    !record ||
    record.deployment_sha256 !== digest(bytes) ||
    !samePair(record, lock) ||
    !samePair(record.from, lock.from)
  )
    throw Error(
      "Deployment does not match the reviewed recommendation. Keep the current site.",
    );
  return lock;
}
export function approvedRecord(data, sha256) {
  const record = data.deployments.find((d) => d.deployment_sha256 === sha256);
  if (!record)
    throw Error(
      "No accepted production deployment for this manifest. Keep the current site.",
    );
  if (record.withdrawn)
    throw Error("Recommendation withdrawn. " + record.withdrawn.en);
  return record;
}
export function selectDeployment(data, ref) {
  const commit =
    ref === "recommended" || ref === "production" ? data.recommended : ref;
  if (!commit)
    throw Error("Recommendations are paused. Keep the current site.");
  const record = data.deployments.find((d) => d.deployment_commit === commit);
  if (!record) throw Error("Choose an accepted production commit from " + file);
  return approvedRecord(data, record.deployment_sha256);
}
export function checkFollow(record, bytes, previous) {
  const lock = verifySnapshot(record, bytes);
  if (record.withdrawn || (previous && !canUpgrade(previous, lock, record)))
    throw Error(
      "No verified upgrade from this panel and Agent. Keep the current site.",
    );
  return lock;
}

// The Git history proves provenance. A separate review attests the live tests.
export function verifyHistory(data, production) {
  for (const record of data.deployments) {
    const commit = record.deployment_commit;
    git("merge-base", "--is-ancestor", commit, production);
    if (
      git(
        "log",
        "--first-parent",
        "-1",
        "--format=%H",
        commit,
        "--",
        "pp.lock.json",
      ) !== commit
    )
      throw Error("Recommend a stable manifest commit, never a trial");
    const bytes = execFileSync("git", ["show", commit + ":pp.lock.json"], {
      cwd: root,
    });
    verifySnapshot(record, bytes);
    for (const start of record.verified_from) {
      const history = git(
        "log",
        "--format=%H",
        commit,
        "--",
        "pp.lock.json",
      ).split("\n");
      if (
        !history.some((sha) =>
          samePair(start, parseLock(git("show", sha + ":pp.lock.json"))),
        )
      )
        throw Error("Unknown starting deployment");
    }
  }
}
