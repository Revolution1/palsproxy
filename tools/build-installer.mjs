import { buildWizard } from "../apps/web/build-wizard.mjs";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

export async function buildInstaller(path) {
  const { metafile } = await build({
    stdin: {
      contents:
        'import {main} from "./tools/site-installer.mjs"; await main(undefined,' +
        JSON.stringify(await buildWizard()) +
        ");",
      resolveDir: process.cwd(),
      sourcefile: "installer-entry.mjs",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    metafile: true,
    banner: {
      js: 'import { createRequire } from "node:module"; const require=createRequire(import.meta.url);',
    },
    define: { "import.meta.main": "false" },
    outfile: path,
  });
  const { components } = JSON.parse(
    readFileSync("docs/third-party/manifest.json", "utf8"),
  );
  const notices = new Set(["LICENSE"]);
  for (const input of Object.keys(metafile.inputs)) {
    const match = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/);
    if (!match) continue;
    const dir = match[0];
    const { name, version } = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf8"),
    );
    const component = components.find(
      (c) => c.name === name && c.version === version,
    );
    if (!component?.notices.length) throw Error("Missing license for " + name);
    for (const notice of component.notices)
      notices.add(join("docs/third-party", notice.file));
  }
  for (const file of notices) {
    const label = file.split("node_modules/").pop();
    appendFileSync(
      path,
      "\n// " +
        label +
        "\n" +
        readFileSync(file, "utf8")
          .split(/[\r\n\u2028\u2029]/)
          .map((line) => "// " + line)
          .join("\n") +
        "\n",
    );
  }
  const help = execFileSync(process.execPath, [path, "--help"], {
    cwd: dirname(path),
    env: { PATH: "" },
    encoding: "utf8",
  });
  if (!help.includes("upgrade DIR")) throw Error("Installer self-check failed");
}
if (import.meta.main) {
  mkdirSync("work/installer", { recursive: true });
  await buildInstaller(join(process.cwd(), "work/installer/installer.mjs"));
}
