import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { git } from "./release.mts";
import { readRecommendations, selectDeployment } from "./recommendations.mjs";
import {
  workerApproval,
  workerUpdateSchema,
  updateName,
} from "../packages/contracts/src/worker-update.ts";
import { sha256 } from "./site-package-verify.mjs";

const path = "pp.worker-update.json";
const repo = "Revolution1/palsproxy";
export function eligible(data, approval, compare = git) {
  const { source } = workerUpdateSchema.parse(approval);
  const start = data.deployments.find((d) => d.deployment_sha256 === source);
  const target = selectDeployment(data, "recommended");
  if (
    !start ||
    !workerApproval(
      data,
      { ...start, tool_commit: start.deployment_commit },
      approval,
    )
  )
    throw Error("Only a rehearsed stable panel path is eligible");
  for (const commit of [start.panel.commit, target.panel.commit])
    if (
      !compare(
        "show",
        commit + ":apps/worker/src/services/upgrade-plan.ts",
      ).includes("workerApproval(")
    )
      throw Error("Both panels must support independent updates");
  // Explicit coarse exclusions in addition to review of data and deployment semantics.
  if (
    compare(
      "diff",
      "--name-only",
      start.panel.commit,
      target.panel.commit,
      "--",
      "wrangler.jsonc",
      "apps/worker/wrangler*.jsonc",
      "packages/database",
      "apps/worker/src/database",
      "apps/worker/src/adapters/manual-dns-actions.ts",
      "apps/worker/src/adapters/supabase-identity.ts",
      "apps/worker/tools/postgres-migrate.ts",
      "apps/worker/src/entry-supabase.ts",
      "apps/worker/src/types.ts",
      "apps/agent",
      "apps/egress",
      "packages/contracts/src/agent*.ts",
    )
  )
    throw Error(
      "Database, RPC, infrastructure or node changes need the full deployment path",
    );
  return target;
}
function verifiedDigest(target) {
  const name = updateName(target),
    tag = "v" + target.panel.version;
  const dir = mkdtempSync(join(tmpdir(), "pp-verify-"));
  const gh = (...args) =>
    execFileSync("gh", args, {
      cwd: dir,
      encoding: "utf8",
      timeout: 180000,
      env: { ...process.env, GH_HOST: "github.com" },
    });
  try {
    const release = JSON.parse(
      gh("api", "repos/" + repo + "/releases/tags/" + tag),
    );
    const asset = release.assets.find((a) => a.name === name);
    if (
      release.tag_name !== tag ||
      release.draft !== false ||
      release.prerelease !== false ||
      asset?.state !== "uploaded"
    )
      throw Error("Missing stable update asset");
    gh("release", "download", tag, "--repo", repo, "--pattern", name);
    const digest = sha256(readFileSync(join(dir, name)));
    if (asset.digest !== "sha256:" + digest)
      throw Error("Release digest mismatch");
    gh(
      "attestation",
      "verify",
      name,
      "--repo",
      repo,
      "--signer-workflow",
      repo + "/.github/workflows/site-package.yml",
      "--source-ref",
      "refs/heads/main",
      "--deny-self-hosted-runners",
    );
    return digest;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  const [option, from, ...extra] = process.argv.slice(2);
  const data = readRecommendations();
  if (option === "--verify" && !from) {
    const approval = JSON.parse(readFileSync(path));
    if (approval !== null) {
      const target = eligible(data, approval);
      if (verifiedDigest(target) !== approval.sha256)
        throw Error("Update digest changed");
    }
  } else if (
    option === "--from" &&
    /^[a-f0-9]{40}$/.test(from) &&
    !extra.length
  ) {
    if (git("status", "--porcelain", "--", path))
      throw Error("Review local approval changes first");
    const source = selectDeployment(data, from),
      target = selectDeployment(data, "recommended");
    const gate = {
      source: source.deployment_sha256,
      target: target.deployment_sha256,
      sha256: verifiedDigest(target),
    };
    eligible(data, gate);
    writeFileSync(path, JSON.stringify(gate, null, 2) + "\n");
    console.log(
      "Review the source, target and digest in a PR. No deployment performed.",
    );
  } else throw Error("Use --verify or --from <rehearsed deployment SHA>");
}
