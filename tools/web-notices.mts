import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = (path: string) =>
  readFileSync(new URL("../" + path, import.meta.url));

export function webNotices() {
  const manifest = JSON.parse(
    read("docs/third-party/manifest.json").toString(),
  );
  const sections = [
    "NOTICE.md",
    "LICENSE",
    "packages/contracts/src/generated/mieru-pattern-LICENSE",
    "apps/web/public/uiarc-LICENSE.txt",
    "apps/web/public/octicons-LICENSE.txt",
    "apps/web/public/client-icons/NOTICE.txt",
    "apps/web/public/client-icons/LICENSE.txt",
  ].map((path) => read(path).toString());
  sections.push(
    "The following inventory includes build and development tools as well as runtime packages.",
  );
  const files = new Map<string, Set<string>>();
  for (const pkg of manifest.components) {
    if (pkg.ecosystem !== "npm") continue;
    if (!pkg.notices.length) throw Error("Missing notice for " + pkg.id);
    for (const { sha256 } of pkg.notices) {
      if (!files.has(sha256)) files.set(sha256, new Set());
      files.get(sha256)!.add(pkg.id);
    }
  }
  for (const [hash, names] of files) {
    const data = read("docs/third-party/licenses/" + hash + ".txt");
    if (createHash("sha256").update(data).digest("hex") !== hash)
      throw Error("License digest mismatch " + hash);
    sections.push([...names].join("\n") + "\n\n" + data.toString());
  }
  return sections.join("\n\n--------------------\n\n");
}
