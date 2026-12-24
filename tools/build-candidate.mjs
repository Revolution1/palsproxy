import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  candidateFile,
  candidateFiles,
  candidateVersion,
  checkDerivedFiles,
} from "./candidate.mts";
import { git, root, panelVersion, agentVersion } from "./release.mts";
import { checkCandidate } from "./candidate-gate.mjs";

const {
  positionals,
  values: { publish, bundle, accept, test },
} = parseArgs({
  allowPositionals: true,
  options: {
    test: { type: "boolean" },
    publish: { type: "boolean" },
    bundle: { type: "boolean" },
    accept: { type: "boolean" },
  },
});
if (
  positionals.length !== 1 ||
  (publish && accept) ||
  (test && (publish || accept))
)
  throw Error(
    "Usage: pnpm release:rc vX.Y.Z-rc.N [--bundle] [--test | --publish]",
  );
const tag = positionals[0];
const version = candidateVersion(tag, panelVersion);
const commit = git("rev-parse", "HEAD");
if (git("status", "--porcelain", "--untracked-files=all"))
  throw Error("Start from a clean source checkout");
const origin = publish || accept ? git("remote", "get-url", "origin") : "";
if (
  (publish || accept) &&
  !/^(?:https:\/\/github\.com\/|git@github\.com:)Revolution1\/palsproxy(?:\.git)?$/.test(
    origin,
  )
)
  throw Error("Expected upstream origin");
if (accept) {
  if (
    process.env.GITHUB_ACTIONS !== "true" ||
    process.env.GITHUB_REF !== "refs/tags/" + tag ||
    process.env.GITHUB_SHA !== commit
  )
    throw Error("Only dispatch acceptance on the candidate tag");
  checkCandidate(
    "Revolution1/palsproxy",
    { commit, version, agent_version: bundle ? agentVersion : null },
    "accept",
  );
}
mkdirSync(join(root, "work"), { recursive: true, mode: 0o700 });
const base = mkdtempSync(join(root, "work/rc-"));
const env = { ...process.env, PP_RC_TAG: tag, WRANGLER_SEND_METRICS: "false" };
delete env.WORKERS_CI_BRANCH;
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { cwd: base, stdio: "inherit", env, ...options });
try {
  run("git", [
    "clone",
    "--quiet",
    "--no-checkout",
    "--no-hardlinks",
    root,
    ".",
  ]);
  run("git", ["checkout", "--quiet", "--detach", commit]);
  if (publish) run("git", ["remote", "set-url", "origin", origin]);
  const buildEnv = Object.fromEntries(
    Object.entries(env).filter(
      ([k]) => !k.startsWith("RC_") && k !== "GH_TOKEN",
    ),
  );
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], {
    env: buildEnv,
  });
  for (const file of candidateFiles) {
    const path = join(base, file);
    writeFileSync(path, candidateFile(readFileSync(path, "utf8"), tag));
  }
  checkDerivedFiles(base, tag);
  run("pnpm", [bundle ? "build" : "build:web"], { env: buildEnv });
  const dist = join(base, "apps/web/dist");
  if (
    !readdirSync(join(dist, "assets")).some(
      (name) =>
        name.endsWith(".js") &&
        readFileSync(join(dist, "assets", name), "utf8").includes(version),
    )
  )
    throw Error("Missing candidate version in built web assets");
  for (const provider of ["postgres", "d1"]) {
    const spec = JSON.parse(
      readFileSync(
        join(dist, "api/_openapi", version, provider + ".json"),
        "utf8",
      ),
    );
    if (spec.info.version !== version)
      throw Error("Candidate OpenAPI version mismatch");
  }
  run("pnpm", ["check:worker"], { env: buildEnv });
  run(process.execPath, [
    "tools/github-release.mjs",
    ...(bundle ? [] : ["--panel"]),
    ...(publish ? ["--publish"] : []),
  ]);
  if (test)
    run("bash", ["tools/test-postgres-release.sh", "--candidate"], {
      env: buildEnv,
    });
  if (accept)
    run(process.execPath, [
      "--test",
      "apps/worker/test/integration/candidate-cloud.ts",
    ]);
} finally {
  rmSync(base, { recursive: true, force: true });
}
