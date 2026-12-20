import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  agentFiles,
  agentVersion,
  assetDir,
  buildInfo,
  git,
  root,
  verifyBuild,
} from "./release.mts";

import { parseArgs } from "node:util";
import {
  agentAssets,
  checkReleases,
  checkTags,
  deployment,
} from "./deployment.mjs";

const { values } = parseArgs({ options: { locked: { type: "boolean" } } });
const target = deployment(values.locked);
const info = target?.info ?? buildInfo(true);
const panel = target?.base ?? root;
function run(cmd, args, cwd = process.cwd(), env = process.env) {
  execFileSync(cmd, args, { cwd, env, stdio: "inherit" });
}
if (target) {
  await checkReleases(target.lock);
  checkTags(target.lock);
  if (!existsSync(panel)) {
    run("git", [
      "clone",
      "--no-hardlinks",
      "--no-checkout",
      "--quiet",
      ".",
      panel,
    ]);
    run("git", ["checkout", "--quiet", "--detach", info.commit], panel);
  }
  if (
    git("-C", panel, "rev-parse", "HEAD") !== info.commit ||
    git("-C", panel, "status", "--porcelain", "--untracked-files=normal")
  )
    throw Error("Expected a clean isolated checkout of v" + info.version);
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], panel);
}
if (!target) run("bash", ["tools/package-agent.sh"]);
const source = target
  ? await agentAssets(target.lock)
  : join("apps/agent/bin", agentVersion);

// The pinned Vite config imports buildInfo from its own checkout. Supply the
// verified pair during the web build, then restore the original build helper.
// No application, Worker, contract or migration file is overlaid.
const helper = join(panel, "tools/release.mts");
const original = target ? readFileSync(helper) : null;
try {
  if (original)
    writeFileSync(
      helper,
      "export function buildInfo(){return " + JSON.stringify(info) + "}\n",
    );
  run("pnpm", ["run", "build:web"], panel, {
    ...process.env,
    VITE_BUNDLED_AGENT: "1",
  });
} finally {
  if (original) writeFileSync(helper, original);
}

const dest = assetDir(panel);
mkdirSync(dest, { recursive: true });
for (const file of agentFiles)
  copyFileSync(join(source, file), join(dest, file));
const { sha256 } = JSON.parse(readFileSync(join(dest, "release.json"), "utf8"));
for (const arch of ["amd64", "arm64"]) {
  const file = "palsproxy-agent-linux-" + arch + ".tar.gz";
  const hash = sha256[arch];
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("Invalid Agent digest");
  const path = join(dest, "sha256", hash);
  mkdirSync(path, { recursive: true });
  copyFileSync(join(dest, file), join(path, file));
}
verifyBuild(target);
