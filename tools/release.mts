import { createHash } from "node:crypto";
import { checkDerivedFiles } from "./candidate.mts";
import { releaseVersionSchema } from "../packages/contracts/src/release.ts";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export function git(...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

export function checkVersion(version: string) {
  if (!releaseVersionSchema.safeParse(version).success)
    throw Error("Expected X.Y.Z, X.Y.Z-preview.N or X.Y.Z-rc.N");
  return version;
}

function manifest(file: string, base = root) {
  return JSON.parse(readFileSync(join(base, file), "utf8"));
}

export const panelVersion = checkVersion(manifest("package.json").version);
export const agentRelease = manifest("apps/agent/release.json");
export const agentVersion = checkVersion(agentRelease.version);

export function channelFor(
  version: string,
  agent: string | null,
  dirty: boolean,
  tags: string[],
  branch?: string,
) {
  if (!tags.includes("v" + version) || branch === "main" || dirty)
    return "preview";
  if (version.includes("-")) return "preview";
  if (agent?.includes("-")) throw Error("Stable builds require a stable Agent");
  return "stable";
}

export const agentTag = "agent-v" + agentVersion;
export const standaloneDir = join(
  root,
  "apps/agent/bin/standalone",
  agentVersion,
);

export function agentBuildInfo() {
  const commit = git("rev-parse", "HEAD");
  const dirty = Boolean(
    git("status", "--porcelain", "--untracked-files=normal"),
  );
  const stable =
    !dirty &&
    !agentVersion.includes("-") &&
    process.env.WORKERS_CI_BRANCH !== "main" &&
    git("tag", "--points-at", "HEAD").split("\n").includes(agentTag);
  return {
    version: agentVersion,
    commit,
    dirty,
    channel: stable ? "stable" : "preview",
  };
}

export function buildInfo(bundled: boolean) {
  const commit = git("rev-parse", "HEAD");
  const derived = process.env.PP_RC_TAG;
  if (derived) checkDerivedFiles(root, derived);
  const dirty =
    !derived &&
    Boolean(git("status", "--porcelain", "--untracked-files=normal"));
  const agent = bundled ? agentVersion : null;
  const channel = channelFor(
    panelVersion,
    agent,
    dirty,
    git("tag", "--points-at", "HEAD").split("\n"),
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

const archive = (arch: string) => "palsproxy-agent-linux-" + arch + ".tar.gz";
export const agentFiles = [
  "install.sh",
  "SHA256SUMS",
  "release.json",
  "palsproxy-agent-source.tar.gz",
  archive("amd64"),
  archive("arm64"),
];
export const assetDir = (base: string) =>
  join(base, "apps/web/dist/downloads/agent");

export function verifyAgent(
  dir: string,
  expected: { version: string; commit: string; channel: string },
  distributed = false,
  hashes?: Record<string, string>,
) {
  if (hashes) {
    for (const name of agentFiles) {
      const hash = createHash("sha256")
        .update(readFileSync(join(dir, name)))
        .digest("hex");
      if (hash !== hashes[name])
        throw Error("Locked Agent digest mismatch for " + name);
    }
  }
  const agent = manifest("release.json", dir);
  if (
    agent.version !== expected.version ||
    agent.commit !== expected.commit ||
    agent.channel !== expected.channel
  )
    throw Error("Agent tag, channel or build revision mismatch");
  const sums = readFileSync(join(dir, "SHA256SUMS"), "utf8");
  const installer = readFileSync(join(dir, "install.sh"), "utf8");
  // A locked installer belongs to the selected Agent, not this checkout.
  if (hashes) {
    if (
      !installer.includes(agent.sha256.amd64) ||
      !installer.includes(agent.sha256.arm64)
    )
      throw Error("Installer missing the locked Agent digests");
  } else if (
    installer !==
    readFileSync(join(root, "tools/install-agent.sh"), "utf8")
      .replaceAll("@AMD64@", agent.sha256.amd64)
      .replaceAll("@ARM64@", agent.sha256.arm64)
  )
    throw Error("Agent installer does not match the build");

  for (const arch of ["amd64", "arm64", "source"]) {
    const name =
      arch === "source" ? "palsproxy-agent-source.tar.gz" : archive(arch);
    const bytes = readFileSync(join(dir, name));
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (
      hash !== agent.sha256[arch] ||
      !sums.split("\n").includes(hash + "  " + name) ||
      (distributed &&
        arch !== "source" &&
        !readFileSync(join(dir, "sha256", hash, name)).equals(bytes))
    )
      throw Error("Agent checksum mismatch for " + arch);
  }
  return agent;
}

export function verifyBuild(target?: {
  trial?: string;
  base: string;
  info: ReturnType<typeof buildInfo> & {
    agent_commit: string;
    deployment_commit: string;
    deployment_sha256: string;
  };
  lock: { sha256: Record<string, string> };
}) {
  const base = target?.base ?? root;
  const build = manifest("apps/web/dist/release.json", base);
  const expected = target?.info ?? buildInfo(build.agent_version !== null);
  for (const [key, value] of Object.entries(expected)) {
    if (value !== build[key])
      throw Error(
        "Release mismatch (" + key + "). Run the matching build again.",
      );
  }
  if (
    build.agent_commit !== target?.info.agent_commit ||
    build.deployment_commit !== target?.info.deployment_commit ||
    build.deployment_sha256 !== target?.info.deployment_sha256
  )
    throw Error("Unexpected deployment or Agent revision");
  if (
    target &&
    (git("-C", base, "rev-parse", "HEAD") !== expected.commit ||
      (!target.trial &&
        git("-C", base, "status", "--porcelain", "--untracked-files=normal")))
  )
    throw Error("The pinned panel checkout has changed");
  if (target?.trial) checkDerivedFiles(base, target.trial);
  if (expected.agent_version)
    verifyAgent(
      assetDir(base),
      {
        version: expected.agent_version,
        commit: target?.info.agent_commit ?? expected.commit,
        channel: target?.trial ? "stable" : expected.channel,
      },
      true,
      target?.lock.sha256,
    );
  return expected;
}
