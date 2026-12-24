import { spawn } from "node:child_process";
import { once } from "node:events";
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
import { agentAssets, checkReleases, checkTags } from "./deployment.mjs";
import { buildTarget } from "./site-trial.mjs";
import {
  candidateFile,
  candidateFiles,
  checkDerivedFiles,
} from "./candidate.mts";

if (import.meta.main) {
  const { values } = parseArgs({ options: { locked: { type: "boolean" } } });
  await buildPanel(
    await buildTarget(values.locked, !!process.env.PP_PREFLIGHT_RC_TAG),
  );
}
export async function buildPanel(target, buildEnv = process.env) {
  const info = target?.info ?? buildInfo(true);
  const panel = target?.base ?? root;
  async function run(cmd, args, cwd = root, env = buildEnv) {
    const child = spawn(cmd, args, { cwd, env, stdio: "inherit" });
    const [code, signal] = await once(child, "close");
    if (code !== 0)
      throw Error(cmd + " " + args[0] + " failed: " + (signal ?? code));
  }
  if (target) {
    await checkReleases(target.lock);
    checkTags(target.lock);
    if (!existsSync(panel)) {
      await run("git", [
        "clone",
        "--no-hardlinks",
        "--no-checkout",
        "--quiet",
        ".",
        panel,
      ]);
      await run("git", ["checkout", "--quiet", "--detach", info.commit], panel);
    }
    if (
      git("-C", panel, "rev-parse", "HEAD") !== info.commit ||
      (!target.trial &&
        git("-C", panel, "status", "--porcelain", "--untracked-files=normal"))
    )
      throw Error("Expected a clean isolated checkout of v" + info.version);
  }
  if (target?.trial && git("-C", panel, "status", "--porcelain"))
    checkDerivedFiles(panel, target.trial);

  async function prepareAgent() {
    if (target) return agentAssets(target.lock);
    await run("bash", ["tools/package-agent.sh"]);
    return join("apps/agent/bin", agentVersion);
  }

  async function buildWeb() {
    if (target)
      await run(
        "pnpm",
        ["install", "--frozen-lockfile", "--prefer-offline"],
        panel,
      );
    if (target?.trial) {
      if (!git("-C", panel, "status", "--porcelain")) {
        for (const name of candidateFiles) {
          const path = join(panel, name);
          writeFileSync(
            path,
            candidateFile(readFileSync(path, "utf8"), target.trial),
          );
        }
      }
      checkDerivedFiles(panel, target.trial);
    }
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
      await run("pnpm", ["run", "build:web"], panel, {
        ...buildEnv,
        VITE_BUNDLED_AGENT: "1",
      });
    } finally {
      if (original) writeFileSync(helper, original);
    }
  }

  // Neither job writes to the other's output. Wait for both, even on failure,
  // so the pinned helper is restored before the caller can retry the build.
  const [agent, web] = await Promise.allSettled([prepareAgent(), buildWeb()]);
  if (agent.status === "rejected") throw agent.reason;
  if (web.status === "rejected") throw web.reason;
  const source = agent.value;
  const dest = assetDir(panel);
  mkdirSync(dest, { recursive: true });
  for (const file of agentFiles)
    copyFileSync(join(source, file), join(dest, file));
  const { sha256 } = JSON.parse(
    readFileSync(join(dest, "release.json"), "utf8"),
  );
  for (const arch of ["amd64", "arm64"]) {
    const file = "palsproxy-agent-linux-" + arch + ".tar.gz";
    const hash = sha256[arch];
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("Invalid Agent digest");
    const path = join(dest, "sha256", hash);
    mkdirSync(path, { recursive: true });
    copyFileSync(join(dest, file), join(path, file));
  }
  // Build the proxy from the selected panel, including in locked site builds.
  if (existsSync(join(panel, "tools/package-egress.sh")))
    await run("bash", ["tools/package-egress.sh"], panel);
  verifyBuild(target);
}
