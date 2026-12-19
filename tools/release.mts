import { createHash } from "node:crypto";
import { releaseVersionSchema } from "../packages/contracts/src/release.ts";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

function manifest(file: string, base = root) {
  return JSON.parse(readFileSync(join(base, file), "utf8"));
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

export const agentTag = "agent-v" + agentVersion;
export const standaloneDir = join(
  root,
  "apps/agent/bin/standalone",
  agentVersion,
);

export function panelPin(value?: string) {
  if (value === undefined) return;
  const match = /^v([0-9.]+)@([0-9a-f]{40})$/.exec(value);
  if (!match)
    throw Error(
      "Expected INSTANCE_PANEL_RELEASE=v<stable version>@<full commit>",
    );
  const [, version, commit] = match;
  return { version: checkVersion(version), commit, tag: "v" + version };
}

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

// In a staged rollout the Worker, API, UI and DB schema stay on the selected PP
// revision. The release coordinator and binaries come from the Agent tag.
export function panelRoot() {
  const pin = panelPin(process.env.INSTANCE_PANEL_RELEASE);
  return pin ? join(root, "work", "agent-panel-" + pin.commit) : root;
}

export function buildInfo(bundled: boolean) {
  const pin = panelPin(process.env.INSTANCE_PANEL_RELEASE);
  if (pin) {
    if (!bundled || process.env.INSTANCE_RELEASE)
      throw Error(
        "Agent rollout requires a bundled build without INSTANCE_RELEASE",
      );
    const agent = agentBuildInfo();
    if (agent.channel !== "stable")
      throw Error("Check out the clean stable " + agentTag + " tag first");
    if (
      git("rev-parse", "refs/tags/" + pin.tag + "^{commit}") !== pin.commit ||
      JSON.parse(git("show", pin.commit + ":package.json")).version !==
        pin.version
    )
      throw Error("Pinned panel tag, commit and version must agree");
    return {
      version: pin.version,
      agent_version: agent.version,
      commit: pin.commit,
      agent_commit: agent.commit,
      dirty: false,
      channel: agent.channel,
    };
  }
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
) {
  const agent = manifest("release.json", dir);
  if (
    agent.version !== expected.version ||
    agent.commit !== expected.commit ||
    agent.channel !== expected.channel
  )
    throw Error("Agent tag, channel or build revision mismatch");
  const sums = readFileSync(join(dir, "SHA256SUMS"), "utf8");
  const installer = readFileSync(join(dir, "install.sh"), "utf8");
  const template = readFileSync(join(root, "tools/install-agent.sh"), "utf8");
  if (
    installer !==
    template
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

export function verifyBuild() {
  const base = panelRoot();
  const build = manifest("apps/web/dist/release.json", base);
  const expected = buildInfo(build.agent_version !== null);
  for (const [key, value] of Object.entries(expected)) {
    if (value !== build[key])
      throw Error("Release mismatch (" + key + "). Run pnpm build again.");
  }
  if (build.agent_commit !== expected.agent_commit)
    throw Error("Unexpected Agent revision");
  if (expected.agent_commit) {
    if (
      git("-C", base, "rev-parse", "HEAD") !== expected.commit ||
      git("-C", base, "status", "--porcelain", "--untracked-files=normal")
    )
      throw Error("The pinned panel checkout has changed");
  }
  if (expected.agent_version)
    verifyAgent(
      assetDir(base),
      {
        version: expected.agent_version,
        commit: expected.agent_commit ?? expected.commit,
        channel: expected.channel,
      },
      true,
    );
  return expected;
}
