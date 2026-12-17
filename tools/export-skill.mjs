import { mkdir, lstat, readFile, writeFile, mkdtemp, cp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve, dirname, relative, sep } from "node:path";
import { tmpdir } from "node:os";
const root = fileURLToPath(new URL("../", import.meta.url));
// Explicit release contents only; never copy a workspace or credential directory.
const files = [
  ["LICENSE", "LICENSE"],
  ["NOTICE.md", "NOTICE.md"],
  ["skills/palsproxy/SKILL.md", "SKILL.md"],
  ["skills/palsproxy/references/fields.md", "references/fields.md"],
  ["skills/palsproxy/references/workflow.md", "references/workflow.md"],
  ["skills/palsproxy/references/recipes.md", "references/recipes.md"],
  ["skills/palsproxy/references/operations.md", "references/operations.md"],
  ...["subscriptions", "agent-usage", "source-library"].map(name => ["docs/" + name + ".md", "docs/" + name + ".md"]),
  ...["recipe.js", "context.json", "template.yaml"].map(name => ["packages/subscriptions/examples/" + name, "packages/subscriptions/examples/" + name]),
];
const stage = await mkdtemp(resolve(tmpdir(), "palsproxy-skill-export-"));
try {
  for (const [source, target] of files) {
    const path = resolve(root, source);
    if (!(await lstat(path)).isFile() || !(await readFile(path, "utf8")).trim()) throw new Error("Invalid skill source: " + source);
    const destination = resolve(stage, "palsproxy", target);
    await mkdir(dirname(destination), { recursive: true });
    if (!source.endsWith(".md")) {
      await cp(path, destination);
      continue;
    }
    // Resolve checkout links against the release allowlist. Unbundled references stay plain text.
    const markdown = (await readFile(path, "utf8")).replace(
      /\[([^\]\n]+)\]\(([^)#\s]+)(#[^)]+)?\)/g,
      (link, label, href, fragment = "") => {
        if (/^[a-z]+:/i.test(href)) return link;
        const match = files.find(([src]) => resolve(root, src) === resolve(dirname(path), href));
        if (!match) return label;
        return `[${label}](${relative(dirname(target), match[1]).split(sep).join("/")}${fragment})`;
      },
    );
    await writeFile(destination, markdown);
  }
  const out = resolve(root, "apps/web/public/downloads");
  await mkdir(out, {recursive: true});
  execFileSync("bash", [resolve(root, "tools/archive.sh"), resolve(out, "palsproxy-skill.tar.gz"), "-C", stage, ...files.map(([, target]) => "palsproxy/" + target)]);
  // Serve the same allowlisted tree with its rewritten relative links.
  const remote = resolve(root, "apps/web/public/skills/palsproxy");
  await rm(remote, { recursive: true, force: true });
  await cp(resolve(stage, "palsproxy"), remote, { recursive: true });
  console.log("Exported PalsProxy skill package and online references");
} finally {
  await rm(stage, { recursive: true, force: true });
}
