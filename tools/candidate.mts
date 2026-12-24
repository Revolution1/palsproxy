import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { releaseVersionSchema } from "../packages/contracts/src/release.ts";

export const candidateFiles = [
  "package.json",
  "apps/web/src/i18n/release-notes.json",
];
export function candidateVersion(tag: string, stable: string) {
  if (
    stable.includes("-") ||
    !tag.startsWith("v" + stable + "-rc.") ||
    !/-rc\.[1-9]\d*$/.test(tag) ||
    !releaseVersionSchema.safeParse(tag.slice(1)).success
  )
    throw Error("Expected v" + stable + "-rc.N with N starting at 1");
  return tag.slice(1);
}

// Preserve all bytes except the two version strings, including release history.
export function candidateFile(source: string, tag: string) {
  const data = JSON.parse(source);
  const { version } = Array.isArray(data) ? data[0] : data;
  const derived = candidateVersion(tag, version);
  const result = source.replace(
    '"version": "' + version + '"',
    '"version": "' + derived + '"',
  );
  if (result === source) throw Error("Missing release version field");
  return result;
}

export function checkDerivedFiles(base: string, tag: string) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: base, encoding: "utf8" });
  const status = git("status", "--porcelain", "--untracked-files=all")
    .trimEnd()
    .split("\n");
  if (
    status.length !== candidateFiles.length ||
    !candidateFiles.every(
      (file) =>
        status.includes(" M " + file) &&
        readFileSync(join(base, file), "utf8") ===
          candidateFile(git("show", "HEAD:" + file), tag),
    )
  )
    throw Error("Candidate checkout differs from its source commit");
}
