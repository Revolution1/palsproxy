import { buildUpdater } from "./build-updater.mjs";
import { buildUpdate } from "../apps/worker/tools/worker-update.mjs";
import { updateName } from "../packages/contracts/src/worker-update.ts";
import { buildInstaller } from "./build-installer.mjs";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  linkSync,
  statSync,
  unlinkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { buildPanel } from "./build-with-agent.mjs";
import { lockedTarget, productionLock } from "./deployment.mjs";
import {
  selectDeployment,
  upstreamRecommendations,
  verifySnapshot,
} from "./recommendations.mjs";
import { root, verifyBuild } from "./release.mts";
import {
  packageName,
  inventory,
  sha256,
  verifyPackage,
} from "./site-package-verify.mjs";

const migrations = "packages/database/postgres/migrations";
const migrate = "apps/worker/tools/postgres-migrate.mjs";
const configName = "wrangler.template.jsonc";
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const write = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

export { packageName };
export function packageTarget(data, snapshot, base) {
  const record = selectDeployment(data, "recommended");
  if (record.deployment_commit !== snapshot.commit)
    throw Error("Expected the currently recommended deployment");
  verifySnapshot(record, snapshot.bytes);
  const target = lockedTarget(snapshot.bytes, false);
  // The source of the deployed pair is the reviewed production snapshot.
  // The workflow's own commit is recorded separately by the attestation.
  target.info.deployment_commit = snapshot.commit;
  target.base = base;
  return target;
}

export function workerTemplate(config, agentVersion) {
  const supported = new Set([
    "$schema",
    "name",
    "main",
    "compatibility_date",
    "compatibility_flags",
    "workers_dev",
    "version_metadata",
    "rules",
    "durable_objects",
    "exports",
    "triggers",
    "observability",
    "vars",
    "assets",
  ]);
  if (
    Object.keys(config).some((key) => !supported.has(key)) ||
    config.name !== "palsproxy" ||
    Object.keys(config.vars).some((key) =>
      /SECRET|TOKEN|PASSWORD$|_KEY$/.test(key),
    ) ||
    config.vars.APP_ORIGIN !== "https://palsproxy.example.com" ||
    config.vars.SUPABASE_URL !== "https://replace-project-reference.supabase.co"
  )
    throw Error("Expected unconfigured upstream Worker");
  const { $schema, ...template } = config;
  return {
    ...template,
    name: "palsproxy-example",
    vars: { ...config.vars, BUNDLED_AGENT_VERSION: agentVersion },
    main: "modules/entry-supabase.js",
    assets: { ...config.assets, directory: "./assets" },
    no_bundle: true,
    find_additional_modules: true,
    rules: [
      {
        type: "CompiledWasm",
        globs: ["**/*.wasm", "**/*-wasm"],
        fallthrough: false,
      },
      { type: "Data", globs: ["**/*.bin"], fallthrough: false },
    ],
  };
}

// Use only the pinned panel's SQL, RPC implementation and dependencies.
async function database(base, dir) {
  const dest = join(dir, migrations);
  mkdirSync(dest, { recursive: true });
  for (const name of readdirSync(join(base, migrations))) {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(name))
      throw Error("Unexpected migration file");
    copyFileSync(join(base, migrations, name), join(dest, name));
  }
  await build({
    absWorkingDir: base,
    entryPoints: ["apps/worker/tools/postgres-migrate.ts"],
    outfile: join(dir, migrate),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    banner: {
      js: 'import { createRequire } from "node:module"; const require=createRequire(import.meta.url);',
    },
  });
}

function runWrangler(cwd, out, env, prebuilt) {
  const result = execFileSync(
    process.execPath,
    [
      join(root, "node_modules/wrangler/bin/wrangler.js"),
      "deploy",
      "--dry-run",
      "--config",
      prebuilt ? configName : "wrangler.jsonc",
      "--outdir",
      out,
      ...(prebuilt ? ["--no-bundle"] : ["--minify"]),
    ],
    { cwd, env, encoding: "utf8" },
  );
  console.log(
    result.split("\n").find((line) => line.includes("Total Upload:")) ??
      "Wrangler dry run passed",
  );
}

// Only operate on the private staging tree. Both GNU tar and bsdtar encode
// hard links natively, preserving the full path inventory after extraction.
function shareContents(dir, files, checkOnly = false) {
  const seen = new Map();
  let saved = 0;
  for (const [name, { sha256, bytes }] of Object.entries(files)) {
    const path = join(dir, name);
    const { dev, ino, mode } = statSync(path, { bigint: true });
    const key = sha256 + ":" + mode;
    const first = seen.get(key);
    if (!first) {
      seen.set(key, { path, dev, ino });
      continue;
    }
    if (dev !== first.dev || ino !== first.ino) {
      if (checkOnly) throw Error("Archive duplicated file contents: " + name);
      unlinkSync(path);
      linkSync(first.path, path);
    }
    saved += bytes;
  }
  return saved;
}

async function assemble(target, bytes, dir, temp, env) {
  const { base } = target;
  const modules = join(dir, "modules");
  const bundled = join(temp, "bundled");
  runWrangler(base, bundled, env, false);
  mkdirSync(modules, { recursive: true });
  for (const name of readdirSync(bundled)) {
    if (name === "README.md" || name.endsWith(".map")) continue;
    if (
      !/^(entry-supabase\.js|[a-f0-9]{40}-(wasm|[\w.-]+\.(wasm|bin)))$/.test(
        name,
      )
    )
      throw Error("Unrecognized Worker module: " + name);
    copyFileSync(join(bundled, name), join(modules, name));
  }
  write(
    join(dir, configName),
    workerTemplate(
      json(join(base, "wrangler.jsonc")),
      target.info.agent_version,
    ),
  );
  for (const file of ["LICENSE", "NOTICE.md"])
    copyFileSync(join(base, file), join(dir, file));
  copyFileSync(
    join(root, "tools/site-package-verify.mjs"),
    join(dir, "verify.mjs"),
  );
  copyFileSync(
    join(root, "tools/site-package-README.md"),
    join(dir, "README.md"),
  );
  writeFileSync(join(dir, "pp.lock.json"), bytes);
  cpSync(join(base, "apps/web/dist"), join(dir, "assets"), { recursive: true });
  await database(base, dir);
  await buildUpdater(join(dir, "updater"));
  const files = inventory(dir);
  for (const name of [
    "index.html",
    "licenses.txt",
    "downloads/palsproxy-skill.tar.gz",
    "downloads/egress/LICENSE.txt",
    "downloads/egress/install.sh",
    "downloads/egress/SHA256SUMS",
    "downloads/egress/pp-egress-linux-amd64",
    "downloads/egress/pp-egress-linux-arm64",
  ])
    if (!files["assets/" + name]?.bytes)
      throw Error("Missing web asset: " + name);
  const sums = readFileSync(
    join(dir, "assets/downloads/egress/SHA256SUMS"),
    "utf8",
  ).split("\n");
  for (const arch of ["amd64", "arm64"]) {
    const name = "pp-egress-linux-" + arch;
    if (
      !sums.includes(
        files["assets/downloads/egress/" + name].sha256 + "  " + name,
      )
    )
      throw Error("Egress checksum mismatch: " + name);
  }
  shareContents(dir, files);
  write(join(dir, "manifest.json"), {
    format: 1,
    release: json(join(dir, "assets/release.json")),
    wrangler: json(join(root, "node_modules/wrangler/package.json")).version,
    files,
  });
  verifyBuild(target);
  return verifyPackage(dir);
}

function rehearse(archive, manifest, temp, env, test) {
  const dir = join(temp, "unpacked");
  mkdirSync(dir);
  execFileSync("tar", ["-xzf", archive, "-C", dir]);
  const checked = verifyPackage(dir);
  const saved = shareContents(dir, checked.files, true);
  if (JSON.stringify(checked) !== JSON.stringify(manifest))
    throw Error("Archive manifest changed");
  const plan = JSON.parse(
    execFileSync(
      process.execPath,
      [migrate, "--supabase-identity-function", "palsproxy_identity_v1"],
      { cwd: dir, env },
    ),
  );
  if (
    plan.mode !== "plan" ||
    !plan.migrations.length ||
    plan.migrations.length !== readdirSync(join(dir, migrations)).length ||
    plan.migrations.some(
      (m, i) =>
        m.version !== i + 1 ||
        manifest.files[migrations + "/" + m.name]?.sha256 !== m.sha256,
    )
  )
    throw Error("Invalid packaged migration plan");
  if (test)
    execFileSync(
      "bash",
      [join(root, "tools/test-postgres-release.sh"), "--package", dir],
      { stdio: "inherit" },
    );
  const out = join(temp, "dry-run");
  runWrangler(dir, out, env, true);
  const names = readdirSync(join(dir, "modules"));
  for (const name of names) {
    if (
      sha256(readFileSync(join(out, name))) !==
      manifest.files["modules/" + name].sha256
    )
      throw Error("Wrangler changed the packaged module " + name);
  }
  const assets = Object.entries(manifest.files).filter(([name]) =>
    name.startsWith("assets/"),
  );
  console.log(
    "Checked modules",
    names.length,
    "migrations",
    plan.migrations.length,
    "static files",
    assets.length,
    "static bytes",
    assets.reduce((n, [, f]) => n + f.bytes, 0),
    "archive duplicate bytes avoided",
    saved,
    "archive bytes",
    statSync(archive).size,
  );
}

async function main() {
  const {
    values: { test },
  } = parseArgs({ options: { test: { type: "boolean" } } });
  const data = upstreamRecommendations();
  const record = selectDeployment(data, "recommended");
  const name = packageName(record);
  const output = join(root, "work/packages");
  mkdirSync(output, { recursive: true });
  const temp = mkdtempSync(join(tmpdir(), "pp-package-"));
  try {
    const snapshot = productionLock(record.deployment_commit);
    const target = packageTarget(data, snapshot, join(temp, "source"));
    const buildEnv = Object.fromEntries(
      Object.entries(process.env).filter(([k]) =>
        /^(PATH|HOME|TMPDIR|LANG|CI|PNPM_HOME|COREPACK_HOME|GOPATH|GOCACHE|GOMODCACHE)$/.test(
          k,
        ),
      ),
    );
    // The pinned egress build embeds the panel commit by default, invalidating
    // both large assets even on a UI-only upgrade. The lock pins provenance.
    await buildPanel(target, { ...buildEnv, GOFLAGS: "-buildvcs=false" });
    const env = {
      HOME: temp,
      WRANGLER_SEND_METRICS: "false",
      PATH: join(temp, "no-git"),
    };
    const dir = join(temp, "package");
    const manifest = await assemble(target, snapshot.bytes, dir, temp, env);
    const archive = join(temp, name);
    execFileSync("bash", [
      join(root, "tools/archive.sh"),
      archive,
      "-C",
      dir,
      ".",
    ]);
    rehearse(archive, manifest, temp, env, test);
    const current = selectDeployment(upstreamRecommendations(), "recommended");
    if (current.deployment_commit !== snapshot.commit)
      throw Error("Recommendation changed while packaging");
    verifySnapshot(current, snapshot.bytes);
    const digest = sha256(readFileSync(archive));
    const installer = join(output, name.replace(".tar.gz", "-installer.mjs"));
    await buildInstaller(installer);
    console.log(
      "Cold download bytes",
      statSync(installer).size + statSync(archive).size,
    );
    await buildUpdate(dir, manifest, join(output, updateName(record)));
    copyFileSync(archive, join(output, name));
    writeFileSync(join(output, name + ".sha256"), digest + "  " + name + "\n");
    console.log("Verified", name, digest);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
if (import.meta.main) await main();
