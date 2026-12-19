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
  agentTag,
  agentVersion,
  assetDir,
  buildInfo,
  git,
  panelPin,
  panelRoot,
  panelVersion,
  standaloneDir,
  verifyBuild,
} from "./release.mts";

const pin = panelPin(process.env.INSTANCE_PANEL_RELEASE);
const production =
  process.env.WORKERS_CI_BRANCH === "production" &&
  process.env.INSTANCE_BRANCH === "production";
// Workers Builds may have a shallow checkout without tags. Only fetch the
// explicitly selected upstream refs, never the latest release.
function ensureTag(tag, commit) {
  const ref = "refs/tags/" + tag;
  if (!git("tag", "--list", tag))
    git(
      "fetch",
      "--no-tags",
      "--depth=1",
      "https://github.com/Revolution1/palsproxy.git",
      ref + ":" + ref,
    );
  if (git("rev-parse", ref + "^{commit}") !== commit)
    throw Error("Release tag does not match the requested revision: " + tag);
}
if (production && !process.env.INSTANCE_RELEASE) {
  ensureTag(pin ? agentTag : "v" + panelVersion, git("rev-parse", "HEAD"));
  if (pin) ensureTag(pin.tag, pin.commit);
}
const info = buildInfo(true);
const panel = panelRoot();
function run(cmd, args, cwd = process.cwd(), env = process.env) {
  execFileSync(cmd, args, { cwd, env, stdio: "inherit" });
}
if (pin) {
  if (!existsSync(panel)) {
    run("git", ["clone", "--local", "--no-checkout", "--quiet", ".", panel]);
    run("git", ["checkout", "--quiet", "--detach", pin.commit], panel);
  }
  if (
    git("-C", panel, "rev-parse", "HEAD") !== pin.commit ||
    git("-C", panel, "status", "--porcelain", "--untracked-files=normal")
  )
    throw Error("Expected a clean isolated checkout of " + pin.tag);
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], panel);
}
run("bash", ["tools/package-agent.sh", ...(pin ? ["--standalone"] : [])]);
const source = pin ? standaloneDir : join("apps/agent/bin", agentVersion);

// The pinned Vite config imports buildInfo from its own checkout. Supply the
// verified pair during the web build, then restore the original build helper.
// No application, Worker, contract or migration file is overlaid.
const helper = join(panel, "tools/release.mts");
const original = pin ? readFileSync(helper) : null;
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
verifyBuild();
