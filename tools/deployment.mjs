import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { newer } from "../packages/contracts/src/release.ts";
import { buildEventSchema } from "../packages/contracts/src/site-upgrade.ts";
import {
  agentFiles,
  checkVersion,
  git,
  root,
  verifyAgent,
} from "./release.mts";

const repository = "Revolution1/palsproxy";
const upstream = "https://github.com/" + repository;
export const lockPath = join(root, "pp.lock.json");
// An independent site can pin a production snapshot without modifying upstream files.
export const sitePath = join(root, "pp.site.lock.json");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// A branch-triggered Workers Build can report the branch in the SHA field.
// Pin the real checkout once. Never use a branch name in an upgrade receipt.
export function workersBuildCommit(env, checkout) {
  const { WORKERS_CI_BRANCH: branch, WORKERS_CI_COMMIT_SHA: reported } = env;
  if (!branch || !/^[a-f0-9]{40}$/.test(checkout))
    throw Error("Expected a Workers Builds branch and full checkout SHA");
  if (reported === checkout) return checkout;
  if (reported && (reported !== branch || /^[a-f0-9]{40}$/i.test(reported)))
    throw Error("Workers Builds commit differs from the checkout");
  if (!buildEventSchema.shape.build.safeParse(env.WORKERS_CI_BUILD_UUID).success)
    throw Error("Branch builds without a push SHA require a Workers Builds UUID");
  return checkout;
}

function exactKeys(value, keys) {
  if (!value || !isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort()))
    throw Error("Invalid pp.lock.json fields. Regenerate the manifest.");
}

export function parseLock(bytes) {
  const lock = JSON.parse(bytes);
  exactKeys(lock, ["schema", "from", "panel", "agent", "sha256"]);
  if (lock.schema !== 1) throw Error("Invalid pp.lock.json schema");
  exactKeys(lock.from, ["panel", "agent"]);
  for (const part of ["panel", "agent"]) {
    const before = lock.from[part],
      after = lock[part];
    for (const entry of [before, after]) {
      exactKeys(entry, ["version", "commit"]);
      if (
        checkVersion(entry.version).includes("-") ||
        typeof entry.commit !== "string" ||
        !/^[0-9a-f]{40}$/.test(entry.commit)
      )
        throw Error("Expected stable versions and full Git commits");
    }
    if (
      !isDeepStrictEqual(before, after) &&
      !newer(after.version, before.version)
    )
      throw Error(
        "Refusing downgrade or replacement of the same " + part + " version",
      );
  }
  if (
    (lock.from.panel.version === lock.panel.version) ===
    (lock.from.agent.version === lock.agent.version)
  )
    throw Error("Advance exactly one component per deployment");
  exactKeys(lock.sha256, agentFiles);
  if (
    agentFiles.some(
      (name) =>
        typeof lock.sha256[name] !== "string" ||
        !/^[0-9a-f]{64}$/.test(lock.sha256[name]),
    )
  )
    throw Error("Expected a SHA-256 digest for every Agent asset");
  return lock;
}

// Source builds remain available for development, initial installs and component
// publication. Workers Builds on production must never fall back to a source build.
export function deployment(explicit = false) {
  const custom = existsSync(sitePath);
  if (
    !custom &&
    !explicit &&
    (process.env.WORKERS_CI_BRANCH ?? git("branch", "--show-current")) !==
      "production"
  )
    return;
  const bytes = readFileSync(custom ? sitePath : lockPath);
  return lockedTarget(bytes,custom);
}

export function lockedTarget(bytes,custom) {
  const lock = parseLock(bytes);
  const info = {
    version: lock.panel.version,
    commit: lock.panel.commit,
    agent_version: lock.agent.version,
    agent_commit: lock.agent.commit,
    deployment_commit: git("rev-parse", "HEAD"),
    deployment_sha256: sha256(bytes),
    channel: "stable",
    dirty: false,
  };
  return {
    lock,
    info,
    custom,
    base: join(root, "work", "agent-panel-" + info.commit),
  };
}

function tagCommit(tag) {
  const ref = "refs/tags/" + tag;
  if (!git("tag", "--list", tag))
    git(
      "fetch",
      "--no-tags",
      ...(git("rev-parse", "--is-shallow-repository") === "true"
        ? ["--depth=1"]
        : []),
      upstream + ".git",
      ref + ":" + ref,
    );
  return git("rev-parse", ref + "^{commit}");
}

export function component(tag, agent = false) {
  const prefix = agent ? "agent-v" : "v";
  if (
    !tag.startsWith(prefix) ||
    checkVersion(tag.slice(prefix.length)).includes("-")
  )
    throw Error("Expected a stable " + prefix + "X.Y.Z tag");
  const commit = tagCommit(tag);
  const file = agent ? "apps/agent/release.json" : "package.json";
  const { version } = JSON.parse(git("show", commit + ":" + file));
  if (tag !== prefix + version) throw Error("Version differs from tag " + tag);
  return { version, commit };
}

export function checkTags(lock) {
  if (
    !isDeepStrictEqual(lock.panel, component("v" + lock.panel.version)) ||
    !isDeepStrictEqual(
      lock.agent,
      component("agent-v" + lock.agent.version, true),
    )
  )
    throw Error("Component tag does not match pp.lock.json");
}

async function download(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok || new URL(response.url).protocol !== "https:") {
    const limited = response.headers.get("x-ratelimit-remaining") === "0";
    throw Error(
      "Cannot fetch " +
        url +
        " (HTTP " +
        response.status +
        ")" +
        (limited ? " GitHub API rate limit exhausted" : ""),
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function published(tag) {
  // Only the GitHub API needs the Actions job's read-only token. Asset
  // downloads follow public redirects without credentials.
  const token = process.env.GITHUB_ACTIONS === "true" && process.env.GH_TOKEN;
  const release = JSON.parse(
    await download(
      "https://api.github.com/repos/" +
        repository +
        "/releases/tags/" +
        encodeURIComponent(tag),
      {
        redirect: "error",
        headers: token ? { Authorization: "Bearer " + token } : {},
      },
    ),
  );
  if (
    release.tag_name !== tag ||
    release.draft !== false ||
    release.prerelease !== false
  )
    throw Error("Expected a published stable GitHub Release for " + tag);
  return release.assets;
}

export async function releaseHashes(panel, agent) {
  const tag = "agent-v" + agent.version;
  // The local tags used for preparation can outlive a stale or incorrect fork.
  const refs = new Map([
    ["refs/tags/v" + panel.version, panel.commit],
    ["refs/tags/" + tag, agent.commit],
  ]);
  const remote = git(
    "ls-remote",
    "--tags",
    upstream + ".git",
    ...[...refs.keys()].flatMap((ref) => [ref, ref + "^{}"]),
  ).split("\n");
  for (const [ref, commit] of refs) {
    if (
      !remote.some(
        (row) =>
          row === commit + "\t" + ref || row === commit + "\t" + ref + "^{}",
      )
    )
      throw Error("Upstream tag mismatch for " + ref);
  }
  const [, assets] = await Promise.all([
    published("v" + panel.version),
    published(tag),
  ]);
  return Object.fromEntries(
    agentFiles.map((name) => {
      const asset = assets.find((file) => file.name === name);
      if (!/^sha256:[a-f0-9]{64}$/.test(asset?.digest))
        throw Error("Missing GitHub SHA-256 for " + name);
      return [name, asset.digest.slice(7)];
    }),
  );
}

// Resolve production once. A site may need an earlier step if it missed an
// upgrade. Never read a candidate from main or accept an unrelated commit.
export function productionLock(ref) {
  if (ref !== "production" && !/^[0-9a-f]{40}$/.test(ref))
    throw Error("Use --follow production or a full production commit");
  git("fetch", "--no-tags", upstream + ".git", "refs/heads/production");
  const head = git("rev-parse", "FETCH_HEAD^{commit}");
  const commit = ref === "production" ? head : ref;
  if (commit !== head) {
    try {
      git("merge-base", "--is-ancestor", commit, head);
    } catch {
      throw Error("Choose a commit in the upstream production history");
    }
  }
  if (!git("ls-tree", "--name-only", commit, "--", "pp.lock.json"))
    throw Error(
      "This production commit has no pp.lock.json. Keep the existing site configuration.",
    );
  const bytes = execFileSync("git", ["show", commit + ":pp.lock.json"], {
    cwd: root,
  });
  return { commit, bytes };
}

export async function checkReleases(lock) {
  if (
    !isDeepStrictEqual(lock.sha256, await releaseHashes(lock.panel, lock.agent))
  )
    throw Error("GitHub Agent release digests differ from the Git manifest");
}

export function checkCommitted({ info, custom }) {
  const path = custom ? "pp.site.lock.json" : "pp.lock.json";
  if (
    git("status", "--porcelain", "--untracked-files=normal") ||
    git("rev-parse", "HEAD") !== info.deployment_commit ||
    sha256(execFileSync("git", ["show", "HEAD:" + path], { cwd: root })) !==
      info.deployment_sha256
  )
    throw Error("Deploy a clean checkout with the committed " + path);
}

export async function agentAssets(lock) {
  const tag = "agent-v" + lock.agent.version;
  const dir = join(root, "work", "downloads", tag);
  mkdirSync(dir, { recursive: true });
  await Promise.all(
    agentFiles.map(async (name) => {
      const file = join(dir, name);
      if (existsSync(file) && sha256(readFileSync(file)) === lock.sha256[name])
        return;
      const bytes = await download(
        upstream + "/releases/download/" + tag + "/" + name,
      );
      if (sha256(bytes) !== lock.sha256[name])
        throw Error("Release digest mismatch for " + name);
      writeFileSync(file, bytes);
    }),
  );
  verifyAgent(dir, { ...lock.agent, channel: "stable" }, false, lock.sha256);
  return dir;
}
