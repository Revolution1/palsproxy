// Invoked manually on a prepared checkout. Never creates or pushes a tag.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import {
  git,
  verifyBuild,
  agentFiles,
  agentBuildInfo,
  verifyAgent,
  standaloneDir,
  agentTag,
  assetDir,
  panelRoot,
} from "./release.mts";

const args = process.argv.slice(2);
const standalone = args[0] === "--agent";
if (standalone) args.shift();
if (args.length && (args.length !== 1 || args[0] !== "--publish"))
  throw Error("Usage: pnpm release:github|release:agent [--publish]");
if (!standalone && process.env.INSTANCE_PANEL_RELEASE)
  throw Error("A staged Agent rollout cannot be published as a panel release");
const build = standalone ? agentBuildInfo() : verifyBuild();
const dir = standalone ? standaloneDir : assetDir(panelRoot());
if (standalone) verifyAgent(dir, build);
const tag = standalone ? agentTag : "v" + build.version;
const prerelease = build.version.includes("-");
const notes = JSON.parse(
  readFileSync(
    new URL(
      standalone
        ? "../apps/agent/release-notes.json"
        : "../apps/web/src/i18n/release-notes.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const entry = standalone ? notes : notes[0];
const title = standalone
  ? "PalsProxy Agent v" + build.version
  : "PalsProxy " + tag;
if (
  entry.version !== build.version ||
  !entry.en.length ||
  entry.en.length !== entry["zh-CN"].length
)
  throw Error("Add bilingual release notes for " + tag);
if (!standalone && !build.agent_version)
  throw Error("Run pnpm build with the Agent included");
const body = [
  standalone ? title : title + " · Agent v" + build.agent_version,
  build.commit,
  "Agent 源码与构建说明 / Corresponding source and build instructions — palsproxy-agent-source.tar.gz (SHA256SUMS)",
  ...["zh-CN", "en"].map((lang) =>
    entry[lang].map((note) => "- " + note).join("\n"),
  ),
].join("\n\n");
if (!args.length) {
  console.log(
    "Local preview only" +
      (build.dirty ? " (uncommitted changes)" : "") +
      "\n" +
      body,
  );
} else {
  if (build.dirty || (!prerelease && build.channel !== "stable"))
    throw Error("Build a clean checkout of the release tag first");
  const origin = git("remote", "get-url", "origin").match(
    /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/,
  );
  if (!origin) throw Error("A GitHub origin is required");
  const ref = "refs/tags/" + tag;
  const remote = git("ls-remote", "--tags", "origin", ref, ref + "^{}").split(
    "\n",
  );
  if (
    git("rev-parse", ref + "^{commit}") !== build.commit ||
    !remote.some((row) => row.split("\t")[0] === build.commit)
  )
    throw Error("Local and remote release tags must point to the built commit");
  execFileSync(
    "gh",
    [
      "release",
      "create",
      tag,
      "--repo",
      origin[1],
      "--verify-tag",
      "--title",
      title,
      "--notes",
      body,
      ...(prerelease ? ["--prerelease"] : []),
      ...(standalone ? ["--latest=false"] : []),
      ...agentFiles.map((file) => join(dir, file)),
    ],
    { stdio: "inherit" },
  );
}
