import { createHash } from "node:crypto";
import { releaseVersionSchema } from "../packages/contracts/src/release.ts";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export function git(...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

export function checkVersion(version: string) {
  if (!releaseVersionSchema.safeParse(version).success)
    throw Error("Expected X.Y.Z, X.Y.Z-preview.N or X.Y.Z-rc.N");
  return version;
}

function manifest(file: string) {
  return JSON.parse(readFileSync(root + file, "utf8"));
}

export const panelVersion = checkVersion(manifest("package.json").version);
export const agentRelease = manifest("apps/agent/release.json");
export const agentVersion = checkVersion(agentRelease.version);

// A shallow fork may not have upstream tags. Pin the exact release commit there.
export function channelFor(
  version: string,
  agent: string | null,
  commit: string,
  dirty: boolean,
  tags: string[],
  pin?: string,
  branch?: string,
) {
  if (pin && pin !== "v" + version + "@" + commit)
    throw Error("INSTANCE_RELEASE must match v<version>@<full commit>");
  const tagged = tags.includes("v" + version);
  if (!pin && (!tagged || branch === "main" || dirty)) return "preview";
  if (dirty) throw Error("A pinned release requires a clean checkout");
  if (version.includes("-")) return "preview";
  if (agent?.includes("-")) throw Error("Stable builds require a stable Agent");
  return "stable";
}

export function buildInfo(bundled: boolean) {
  const commit = git("rev-parse", "HEAD");
  const dirty = Boolean(
    git("status", "--porcelain", "--untracked-files=normal"),
  );
  const agent = bundled ? agentVersion : null;
  const channel = channelFor(
    panelVersion,
    agent,
    commit,
    dirty,
    git("tag", "--points-at", "HEAD").split("\n"),
    process.env.INSTANCE_RELEASE,
    process.env.WORKERS_CI_BRANCH,
  );
  return {
    version: panelVersion,
    agent_version: agent,
    commit,
    dirty,
    channel,
  };
}

const dir = root + "apps/web/dist/downloads/agent/";
const archive = (arch: string) => "palsproxy-agent-linux-" + arch + ".tar.gz";
export const agentAssets = [
  "install.sh",
  "SHA256SUMS",
  "release.json",
  "palsproxy-agent-source.tar.gz",
  archive("amd64"),
  archive("arm64"),
].map((file) => dir + file);

export function verifyBuild() {
  const build = manifest("apps/web/dist/release.json");
  const expected = buildInfo(build.agent_version !== null);
  for (const [key, value] of Object.entries(expected)) {
    if (value !== build[key])
      throw Error("Release mismatch (" + key + "). Run pnpm build again.");
  }
  if (build.agent_version) {
    const agent = manifest("apps/web/dist/downloads/agent/release.json");
    if (
      agent.version !== build.agent_version ||
      agent.commit !== build.commit ||
      agent.channel !== build.channel
    )
      throw Error("The Agent and panel builds do not match");
    const sums = readFileSync(dir + "SHA256SUMS", "utf8");
    const installer = readFileSync(dir + "install.sh", "utf8");
    for (const arch of ["amd64", "arm64", "source"]) {
      const name =
        arch === "source" ? "palsproxy-agent-source.tar.gz" : archive(arch);
      const hash = createHash("sha256")
        .update(readFileSync(dir + name))
        .digest("hex");
      if (
        hash !== agent.sha256[arch] ||
        !sums.split("\n").includes(hash + "  " + name) ||
        (arch !== "source" &&
          (!installer.includes("arch=" + arch + "; digest=" + hash + " ;;") ||
            !readFileSync(dir + "sha256/" + hash + "/" + name).equals(
              readFileSync(dir + name),
            )))
      )
        throw Error("Agent checksum mismatch for " + arch);
    }
  }
  return expected;
}
