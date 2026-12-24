import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

// A PR checkout is the test merge. A push can contain more than one commit.
// Restrict the shortcut to a complete diff against the event's own base.
export function changedFiles(base) {
  if (!/^[a-f0-9]{40}$/.test(base ?? "")) return [];
  const parents = git("rev-list", "-1", "--parents", "HEAD").trim().split(" ");
  if (parents[1] !== base) return [];
  const fields = git(
    "diff",
    "--no-renames",
    "--name-status",
    "-z",
    base,
    "HEAD",
  ).split("\0");
  const files = [];
  for (let i = 0; i + 1 < fields.length; i += 2)
    files.push({ status: fields[i], path: fields[i + 1] });
  return files;
}

export function checks(files) {
  if (
    files.length === 1 &&
    files[0].path === "pp.lock.json" &&
    files[0].status === "M"
  )
    return [{ kind: "manifest" }];
  const docs = (file) =>
    /^(?:README[^/]*|CONTRIBUTING|SECURITY|docs\/.+)\.md$/.test(file.path) &&
    !file.path.startsWith("docs/third-party");
  if (files.length && files.every(docs)) return [{ kind: "docs" }];
  if (
    files.some(
      (file) =>
        ["pp.recommended.json", "pp.worker-update.json"].includes(file.path) &&
        file.status === "M",
    ) &&
    files.every(
      (file) =>
        docs(file) ||
        ["pp.recommended.json", "pp.worker-update.json"].includes(file.path),
    )
  )
    return [{ kind: "recommendation" }];

  if (
    files.length &&
    files.every(
      (file) => docs(file) || /^apps\/web\/(?:src|test)\//.test(file.path),
    )
  )
    return [{ kind: "web" }];

  const panelOnly =
    files.length > 0 &&
    files.every(
      (file) =>
        docs(file) ||
        /^(?:apps\/(?:worker|web)|packages\/(?:database|subscriptions))\//.test(
          file.path,
        ),
    );
  const jobs = panelOnly
    ? [{ kind: "panel" }]
    : [{ kind: "build" }, { kind: "go" }];
  const shards = 4;
  for (let n = 1; n <= shards; n++)
    jobs.push({ kind: "test", shard: n + "/" + shards });
  return jobs;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const include = checks(changedFiles(process.env.BASE_SHA));
  console.log("matrix=" + JSON.stringify({ include }));
}
