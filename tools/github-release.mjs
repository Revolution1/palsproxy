// Invoked manually on a prepared checkout. Never creates or pushes a tag.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { checkCandidate } from "./candidate-gate.mjs";
import {
  git,
  verifyBuild,
  agentFiles,
  agentBuildInfo,
  verifyAgent,
  standaloneDir,
  agentTag,
  assetDir,
  root,
} from "./release.mts";

const {
  values: { agent: standalone, panel, publish, "check-rc": checkRC },
} = parseArgs({
  options: {
    agent: { type: "boolean" },
    panel: { type: "boolean" },
    publish: { type: "boolean" },
    "check-rc": { type: "boolean" },
  },
});
if (standalone && panel) throw Error("Select one release type");
const build = standalone ? agentBuildInfo() : verifyBuild();
const dir = standalone ? standaloneDir : assetDir(root);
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
if (panel && build.agent_version !== null)
  throw Error("Use pnpm build:web for an independent panel release");
if (!standalone && !panel && !build.agent_version)
  throw Error("Run pnpm build with the Agent included");
const body = [
  standalone || panel ? title : title + " · Agent v" + build.agent_version,
  build.commit,
  panel
    ? "仅面板，升级请使用配套部署清单。 / Panel only. Use the matching Git manifest to upgrade."
    : "Agent 源码与构建说明 / Corresponding source and build instructions — palsproxy-agent-source.tar.gz (SHA256SUMS)",
  ...["zh-CN", "en"].map((lang) =>
    entry[lang].map((note) => "- " + note).join("\n"),
  ),
].join("\n\n");
if (checkRC && (publish || standalone || prerelease))
  throw Error("Use --check-rc on an unpublished stable panel or full build");
if (!publish && !checkRC) {
  console.log(
    "Local preview only" +
      (build.dirty ? " (uncommitted changes)" : "") +
      "\n" +
      body,
  );
} else {
  if (build.dirty || (publish && !prerelease && build.channel !== "stable"))
    throw Error("Build a clean checkout of the release tag first");
  const origin = git("remote", "get-url", "origin").match(
    /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/,
  );
  if (!origin) throw Error("A GitHub origin is required");
  if (checkRC) {
    await checkCandidate(origin[1], build, "promote");
    process.exit(0);
  }
  const ref = "refs/tags/" + tag;
  const remote = git("ls-remote", "--tags", "origin", ref, ref + "^{}").split(
    "\n",
  );
  if (
    git("rev-parse", ref + "^{commit}") !== build.commit ||
    !remote.some((row) => row.split("\t")[0] === build.commit)
  )
    throw Error("Local and remote release tags must point to the built commit");
  if (!standalone && (!prerelease || build.version.includes("-rc."))) {
    if (prerelease && process.env.PP_RC_TAG !== tag)
      throw Error(
        "Use pnpm release:rc to derive a candidate from the stable source",
      );
    await checkCandidate(origin[1], build, prerelease ? "publish" : "promote");
  }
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
      "--latest=false",
      ...(panel ? [] : agentFiles.map((file) => join(dir, file))),
    ],
    { stdio: "inherit" },
  );
}
