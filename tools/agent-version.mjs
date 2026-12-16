import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

// Include local Go replacements and embedded assets. This also works in
// shallow CI checkouts and for uncommitted Agent changes in local builds.
const hash = createHash("sha256");
const paths = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    "apps/agent/cmd",
    "apps/agent/internal",
    "apps/agent/third_party",
    "apps/agent/go.mod",
    "apps/agent/go.sum",
  ],
  { encoding: "utf8" },
);
for (const path of paths.split("\0").sort()) {
  if (
    !path ||
    !existsSync(path) ||
    path.endsWith("_test.go") ||
    path.endsWith(".md")
  )
    continue;
  hash.update(path).update("\0").update(readFileSync(path)).update("\0");
}
const source = hash.digest("hex");
if (process.argv[2] === "--digest") {
  console.log(source);
} else {
  const { agentRelease, agentVersion } = await import("./release.mts");
  if (agentRelease.source_sha256 !== source) {
    throw Error(
      "Agent sources changed. Bump apps/agent/release.json and set source_sha256 to " +
        source,
    );
  }
  console.log(agentVersion);
}
