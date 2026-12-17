// Invoked manually on a prepared checkout. Never creates or pushes a tag.
import { execFileSync } from "node:child_process";
import { git, verifyBuild, agentAssets } from "./release.mts";
import notes from "../apps/web/src/i18n/release-notes.json" with { type: "json" };

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--publish"))
  throw Error("Usage: pnpm release:github [--publish]");
const build = verifyBuild();
const tag = "v" + build.version;
const prerelease = tag.includes("-");
const entry = notes[0];
if (
  entry.version !== build.version ||
  !entry.en.length ||
  entry.en.length !== entry["zh-CN"].length
)
  throw Error("Add bilingual release notes for " + tag);
if (!build.agent_version) throw Error("Run pnpm build with the Agent included");
const body = [
  "PalsProxy " + tag + " · Agent v" + build.agent_version,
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
      "PalsProxy " + tag,
      "--notes",
      body,
      ...(prerelease ? ["--prerelease"] : []),
      ...agentAssets,
    ],
    { stdio: "inherit" },
  );
}
