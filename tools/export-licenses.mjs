import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import {
  readFile,
  readdir,
  realpath,
  mkdir,
  mkdtemp,
  writeFile,
  rename,
  rm,
  lstat,
} from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "docs/third-party");
const generator = "palsproxy-license-inventory-v1";
const check = process.argv.includes("--check");
if (process.argv.slice(2).some((arg) => arg !== "--check"))
  throw new Error("Supported option: --check");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  });
const npmDirectories = new Map();
const components = new Map(),
  texts = new Map(),
  provenance = new Map(),
  inputs = {};
const targets = ["linux/amd64", "linux/arm64", "darwin/arm64"];
// Match the three built Agent artifacts rather than assuming Linux covers macOS.
const cgoEnabledByTarget = { "linux/amd64": false, "linux/arm64": false, "darwin/arm64": true };
const noticeName =
  /(?:^|[._-])(?:licen[sc]e|copying|copyright|notice|patents|ofl)(?:[._-]|$)/i;
const noticeDirectory = /^(?:licen[sc]es?|third[-_]party[-_]licen[sc]es?)$/i;

async function filesAt(directory, prefix = "", inNotices = false) {
  const result = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort(
    (a, b) => a.name.localeCompare(b.name, "en"),
  )) {
    if (["node_modules", ".git"].includes(entry.name) || entry.isSymbolicLink())
      continue;
    const path = join(directory, entry.name),
      name = prefix + entry.name;
    if (entry.isDirectory())
      result.push(
        ...(await filesAt(
          path,
          name + "/",
          inNotices || noticeDirectory.test(entry.name),
        )),
      );
    else if (entry.isFile() && (inNotices || noticeName.test(entry.name)))
      result.push({ path, name });
  }
  return result;
}
async function collect(component, directory) {
  for (const { path, name } of await filesAt(directory)) {
    const bytes = await readFile(path);
    if (!bytes.length) continue;
    const digest = hash(bytes);
    texts.set(digest, bytes);
    if (
      !component.notices.some(
        (item) => item.source === name && item.sha256 === digest,
      )
    )
      component.notices.push({
        source: name,
        sha256: digest,
        file: "licenses/" + digest + ".txt",
      });
  }
  component.notices.sort(
    (a, b) =>
      a.source.localeCompare(b.source, "en") ||
      a.sha256.localeCompare(b.sha256, "en"),
  );
}
function componentFor(ecosystem, name, version) {
  const id = ecosystem + ":" + name + "@" + version;
  if (!components.has(id))
    components.set(id, {
      id,
      ecosystem,
      name,
      version,
      declared_license: null,
      targets: [],
      notices: [],
    });
  return components.get(id);
}
async function recordInput(path) {
  inputs[relative(root, path).split("\\").join("/")] = hash(
    await readFile(path),
  );
}
async function treeHash(directory, shippedFiles) {
  const digest = createHash("sha256");
  async function walk(current, prefix = "") {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name, "en"),
    )) {
      const name = prefix + entry.name,
        path = join(current, entry.name);
      if (shippedFiles && !entry.isDirectory() && !shippedFiles.has(name))
        continue;
      if (entry.isSymbolicLink())
        throw new Error("Replacement source contains a symbolic link: " + name);
      if (entry.isDirectory()) await walk(path, name + "/");
      else if (entry.isFile())
        digest.update(name + "\0" + hash(await readFile(path)) + "\n");
    }
  }
  await walk(directory);
  return digest.digest("hex");
}

// pnpm owns workspace/peer/optional dependency resolution. Include installed
// development dependencies because font and build-time assets may be shipped.
const licenseGroups = JSON.parse(run("pnpm", ["licenses", "list", "--json"]));
if (licenseGroups.error) throw new Error(licenseGroups.error.message);
for (const group of Object.values(licenseGroups)) {
  if (!Array.isArray(group))
    throw new Error("Unexpected pnpm license inventory");
  for (const dependency of group) {
    for (const path of dependency.paths) {
      const directory = await realpath(path),
        metadata = JSON.parse(
          await readFile(join(directory, "package.json"), "utf8"),
        );
      const component = componentFor("npm", metadata.name, metadata.version);
      if (!npmDirectories.has(component.id))
        npmDirectories.set(component.id, new Set());
      npmDirectories.get(component.id).add(directory);
      component.declared_license =
        metadata.license ?? dependency.license ?? null;
      component.targets = ["installed-workspace-including-development"];
      await collect(component, directory);
    }
  }
}
const projects = JSON.parse(
  run("pnpm", ["list", "-r", "--depth", "-1", "--json"]),
);
if (!Array.isArray(projects))
  throw new Error("Unable to enumerate workspace manifests");
for (const project of projects) {
  const path = resolve(project.path, "package.json");
  if (!path.startsWith(root))
    throw new Error("Workspace manifest is outside the repository");
  await recordInput(path);
}
await recordInput(join(root, "pnpm-lock.yaml"));
await recordInput(join(root, "pnpm-workspace.yaml"));
const agent = join(root, "apps/agent");
for (const name of ["go.mod", "go.sum", "third_party/LOCAL-PATCHES.md"])
  await recordInput(join(agent, name));
for (const target of targets) {
  const [GOOS, GOARCH] = target.split("/");
  const lines = run(
    "go",
    [
      "list",
      "-deps",
      "-f",
      "{{if .Module}}{{.Module.Path}}|{{.Module.Version}}|{{.Module.Dir}}{{if .Module.Replace}}|{{.Module.Replace.Dir}}{{end}}{{end}}",
      "./cmd/palsproxy-agent",
    ],
    { cwd: agent, env: { ...process.env, GOOS, GOARCH, CGO_ENABLED: cgoEnabledByTarget[target] ? "1" : "0" } },
  );
  for (const line of new Set(lines.split("\n").filter(Boolean))) {
    const [name, version, directory, replacement] = line.split("|");
    if (name === "palsproxy/agent") continue;
    if (!version || !directory)
      throw new Error("Incomplete Go module metadata: " + name);
    const component = componentFor("go", name, version);
    component.targets.push(target);
    if (!component.notices.length) await collect(component, directory);
    if (replacement) {
      const path = relative(root, await realpath(replacement));
      if (path.startsWith(".."))
        throw new Error("Replacement must be inside the repository");
      component.replacement = path;
      // Match the files that package-agent.sh copies. Local ignored upstream
      // fixtures must not change the manifest on a clean checkout.
      const shippedFiles = new Set(
        run("git", ["ls-files", "-z", "--cached", "--", "."], {
          cwd: replacement,
        }).split("\0").filter(Boolean),
      );
      if (!shippedFiles.size) throw new Error("Untracked replacement: " + path);
      inputs[path + "/"] = await treeHash(replacement, shippedFiles);
    }
  }
}
const goRoot = run("go", ["env", "GOROOT"], { cwd: agent }).trim();
const goVersion = run("go", ["env", "GOVERSION"], { cwd: agent }).trim();
const standard = componentFor("go-toolchain", "Go standard library", goVersion);
standard.targets = targets;
for (const name of ["LICENSE", "PATENTS"]) {
  try {
    const bytes = await readFile(join(goRoot, name)),
      digest = hash(bytes);
    texts.set(digest, bytes);
    standard.notices.push({
      source: name,
      sha256: digest,
      file: "licenses/" + digest + ".txt",
    });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
await collect(standard, join(goRoot, "src/vendor"));
const sorted = [...components.values()].sort((a, b) =>
  a.id.localeCompare(b.id, "en"),
);
await recordInput(join(root, "tools/export-licenses.mjs"));
const sourceDirectory = join(root, "docs/third-party-sources");
const sourceFile = join(sourceDirectory, "sources.json");
await recordInput(sourceFile);
const sources = JSON.parse(await readFile(sourceFile, "utf8"));
async function pinnedProvenance(file, digest) {
  if (
    !/^[a-z0-9][a-z0-9.-]*\.json$/.test(file) ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    throw new Error("Invalid package provenance record");
  const path = join(sourceDirectory, file),
    bytes = await readFile(path);
  if (hash(bytes) !== digest)
    throw new Error("Pinned package provenance checksum mismatch");
  await recordInput(path);
  const artifact = "provenance/" + file;
  provenance.set(artifact, bytes);
  return { artifact, bytes };
}
for (const source of sources.records) {
  const component = components.get(source.id);
  if (!component) continue;
  if (!/^[a-f0-9]{40}$/.test(source.git_head))
    throw new Error("Invalid pinned upstream commit");
  component.upstream = {
    registry: source.registry,
    git_head: source.git_head,
    release_ref: source.release_ref ?? null,
    package_integrity: source.package_integrity,
  };
  if (source.verification) {
    const proof = source.verification;
    if (
      component.ecosystem !== "npm" ||
      proof.method !== "identical-distribution-code" ||
      !/^[a-f0-9]{40}$/.test(proof.published_git_head) ||
      !/^[a-f0-9]{64}$/.test(proof.package_tree_sha256) ||
      !/^[a-z0-9][a-z0-9.-]*\.json$/.test(proof.evidence_file) ||
      !/^[a-f0-9]{64}$/.test(proof.evidence_sha256)
    )
      throw new Error("Invalid package provenance record");
    const { artifact } = await pinnedProvenance(
      proof.evidence_file,
      proof.evidence_sha256,
    );
    const directories = npmDirectories.get(component.id);
    if (!directories?.size)
      throw new Error("Missing installed package for provenance");
    for (const directory of directories)
      if ((await treeHash(directory)) !== proof.package_tree_sha256)
        throw new Error("Installed package differs from pinned provenance");
    component.upstream.verification = { ...proof, evidence_file: artifact };
  }
  for (const notice of source.notices) {
    if (
      notice.file !== notice.sha256 + ".txt" ||
      !/^[a-f0-9]{64}$/.test(notice.sha256) ||
      !notice.url.includes("/" + source.git_head + "/")
    )
      throw new Error("Invalid upstream notice record");
    const path = join(sourceDirectory, notice.file),
      bytes = await readFile(path);
    if (hash(bytes) !== notice.sha256)
      throw new Error("Pinned upstream notice checksum mismatch");
    await recordInput(path);
    texts.set(notice.sha256, bytes);
    component.notices.push({
      source: notice.url,
      sha256: notice.sha256,
      file: "licenses/" + notice.sha256 + ".txt",
    });
  }
  component.notices.sort(
    (a, b) =>
      a.source.localeCompare(b.source, "en") ||
      a.sha256.localeCompare(b.sha256, "en"),
  );
}
for (const audit of sources.native_audits ?? []) {
  if (
    !Array.isArray(audit.component_ids) ||
    new Set(audit.component_ids).size !== audit.component_ids.length
  )
    throw new Error("Invalid native bundle audit");
  const installed = audit.component_ids.filter((id) => components.has(id));
  if (!installed.length) continue;
  const { artifact, bytes } = await pinnedProvenance(audit.file, audit.sha256),
    proof = JSON.parse(bytes);
  if (
    proof.schema_version !== 1 ||
    proof.status !== "partial" ||
    !Array.isArray(proof.packages) ||
    !Array.isArray(proof.notice_files)
  )
    throw new Error("Invalid native bundle audit");
  for (const notice of proof.notice_files) {
    if (
      !/^[a-f0-9]{64}$/.test(notice.sha256) ||
      notice.file !== notice.sha256 + ".txt"
    )
      throw new Error("Invalid native original notice");
    const path = join(sourceDirectory, notice.file),
      bytes = await readFile(path);
    if (hash(bytes) !== notice.sha256)
      throw new Error("Native original notice checksum mismatch");
    await recordInput(path);
    texts.set(notice.sha256, bytes);
  }
  const originals = new Set(proof.notice_files.map((n) => n.sha256));
  const crates = new Map(proof.rust_sources.map((c) => [c.id, c]));
  function checkNotices(source) {
    if (
      !source?.notices?.length ||
      source.notices.some(
        (n) => !originals.has(n.sha256) || n.file !== n.sha256 + ".txt",
      )
    )
      throw new Error("Missing native notice for " + source?.id);
  }
  for (const crate of crates.values()) {
    checkNotices(crate);
    if (crate.state.startsWith("collected")) continue;
    if (crate.state !== "published-declaration-and-standard-text")
      throw new Error("Unverified Rust notice for " + crate.id);
    const declaration = crate.notices.find(
      (n) =>
        n.archive_path === crate.name + "-" + crate.version + "/Cargo.toml",
    );
    const cargo = texts.get(declaration?.sha256)?.toString();
    const license = cargo?.match(/^license = "(MIT(?:\/Apache-2\.0)?)"$/m)?.[1];
    if (
      !cargo?.includes('name = "' + crate.name + '"') ||
      !cargo.includes('version = "' + crate.version + '"') ||
      !license ||
      !license
        .split("/")
        .every((id) =>
          crate.notices.some(
            (n) => n.role === "standard-license-text" && n.license_id === id,
          ),
        )
    )
      throw new Error("Incomplete declared license for " + crate.id);
  }
  for (const graph of proof.rust_target_build_graphs ?? []) {
    const lock = proof.rust_lockfiles.find(
        (l) => l.component === graph.component,
      ),
      source = proof.native_sources.find((s) => s.id === graph.component);
    if (
      !lock ||
      !source ||
      graph.target !== "aarch64-apple-darwin" ||
      graph.source_archive_sha256 !== source.archive_sha256 ||
      graph.original_lock?.sha256 !== lock.lock_sha256 ||
      !Array.isArray(graph.external_dependency_drift) ||
      graph.external_dependency_drift.length
    )
      throw new Error("Invalid native target graph provenance");
    for (const record of [graph.original_lock, graph.updated_lock, graph.graph])
      if (
        typeof record?.text !== "string" ||
        hash(record.text) !== record.sha256
      )
        throw new Error("Native target graph checksum mismatch");
    const ids = [
      ...new Set(
        graph.graph.text
          .trim()
          .split("\n")
          .map((line) => {
            const match = line.match(/^([A-Za-z0-9_-]+) v([^ ]+)/);
            if (!match) throw new Error("Invalid native Cargo graph line");
            return match[1] + "@" + match[2];
          }),
      ),
    ].sort();
    const version = source.version;
    const required = ids.filter(
      (id) => id !== "librsvg@" + version && id !== "librsvg-c@" + version,
    );
    if (
      JSON.stringify(ids) !== JSON.stringify(graph.crates) ||
      JSON.stringify(required) !==
        JSON.stringify(graph.required_registry_crates) ||
      required.some((id) => !crates.has(id) || !lock.crates.includes(id))
    )
      throw new Error("Native target graph inventory mismatch");
  }
  for (const id of installed) {
    const component = components.get(id),
      pkg = proof.packages.find((p) => p.id === id),
      directories = npmDirectories.get(id);
    if (
      component.ecosystem !== "npm" ||
      !pkg ||
      pkg.coverage?.complete !== false ||
      !/^[a-f0-9]{64}$/.test(pkg.package_tree_sha256) ||
      !directories?.size
    )
      throw new Error("Invalid native bundle audit");
    const coverage = pkg.coverage;
    const graph = proof.rust_target_build_graphs.find(
      (g) => g.component === pkg.rsvg_lock,
    );
    if (
      !coverage.target_build_graph_verified ||
      !graph ||
      pkg.rsvg_lock !== "rsvg@" + pkg.versions.rsvg
    )
      throw new Error("Missing verified native target graph");
    const required = graph.required_registry_crates;
    const supplemental = required.filter(
      (id) =>
        crates.get(id).state === "published-declaration-and-standard-text",
    );
    if (
      coverage.required_rust_components !== required.length ||
      coverage.required_rust_originals !==
        required.length - supplemental.length ||
      coverage.required_rust_declarations_with_standard_text !==
        supplemental.length ||
      JSON.stringify(coverage.pending_required_crate_originals) !==
        JSON.stringify(supplemental)
    )
      throw new Error("Native target coverage mismatch");

    const nativeIds = Object.entries(pkg.versions).map(
      ([name, v]) => name + "@" + v,
    );
    if (
      nativeIds.length !== coverage.listed_native_components ||
      nativeIds.length !== coverage.listed_native_originals ||
      nativeIds.length !== pkg.native_component_ids.length ||
      nativeIds.some((id) => !pkg.native_component_ids.includes(id))
    )
      throw new Error("Native component inventory mismatch");
    for (const id of nativeIds)
      checkNotices(proof.native_sources.find((source) => source.id === id));
    for (const records of [
      proof.rust_standard_libraries,
      proof.rust_library_copyrights,
    ])
      checkNotices(
        records.find(
          (record) =>
            record.package_version === component.version &&
            pkg.rust_compiler_commits.includes(record.compiler_sha),
        ),
      );

    // Retain the publisher's own package notice and the complete declared
    // terms separately from the still partial binary attribution audit.
    checkNotices(pkg);
    if (
      component.declared_license !== "LGPL-3.0-or-later" ||
      !pkg.notices.some(
        (n) =>
          n.archive_path === "package/README.md" &&
          n.sha256 === pkg.files["README.md"],
      ) ||
      !["lgpl", "gpl"].every((name) =>
        pkg.notices.some(
          (n) => n.url === "https://www.gnu.org/licenses/" + name + "-3.0.txt",
        ),
      )
    )
      throw new Error("Missing native publisher notice or GNU terms");
    for (const n of pkg.notices)
      component.notices.push({
        source: n.url ?? pkg.url + "#" + n.archive_path,
        sha256: n.sha256,
        file: "licenses/" + n.file,
      });
    for (const directory of directories) {
      const versions = await readFile(join(directory, "versions.json"), "utf8");
      if (
        (await treeHash(directory)) !== pkg.package_tree_sha256 ||
        hash(versions) !== pkg.versions_json_sha256 ||
        !isDeepStrictEqual(JSON.parse(versions), pkg.versions) ||
        hash(await readFile(join(directory, "README.md"))) !== pkg.files["README.md"]
      )
        throw new Error("Installed native package differs from pinned audit");
    }
    component.upstream = {
      ...component.upstream,
      native_audit: {
        status: "partial",
        evidence_file: artifact,
        evidence_sha256: audit.sha256,
        coverage: pkg.coverage,
      },
    };
  }
}
const missing = sorted
  .filter((item) => !item.notices.length)
  .map((item) => item.id);
const manifest = {
  generator,
  schema_version: 2,
  scope: {
    javascript:
      "All installed workspace dependencies, including build/development dependencies",
    agent: { entrypoint: "./cmd/palsproxy-agent", targets, cgo_enabled_by_target: cgoEnabledByTarget },
    standard_library_vendor_notices: true,
  },
  inputs: Object.fromEntries(
    Object.entries(inputs).sort(([a], [b]) => a.localeCompare(b, "en")),
  ),
  components: sorted,
  missing_notice_files: missing,
};
const manifestBytes = JSON.stringify(manifest, null, 2) + "\n";
const notice = [
  "PalsProxy third-party dependency inventory",
  "",
  "Generated from installed packages and Go dependency resolution.",
  "License identifiers are package declarations. Original notices are preserved by hash.",
  "Project licensing and release approval remain separate delivery requirements.",
  "",
  ...sorted.flatMap((item) => [
    `${item.name} ${item.version} (${item.ecosystem})`,
    `Declared license: ${typeof item.declared_license === "string" ? item.declared_license : JSON.stringify(item.declared_license)}`,
    `Targets: ${item.targets.join(", ")}`,
    ...(item.upstream?.verification
      ? [
          "Provenance: identical distribution code; evidence " +
            item.upstream.verification.evidence_file,
        ]
      : []),
    ...(item.upstream?.native_audit
      ? [
          "Native bundle audit: partial; evidence " +
            item.upstream.native_audit.evidence_file,
          "Originals collected from listed native sources: " +
            item.upstream.native_audit.coverage.listed_native_originals +
            "/" +
            item.upstream.native_audit.coverage.listed_native_components +
            ". Binary linkage remains unverified.",
          "Target Rust crates with published declarations and separate standard terms only: " +
            item.upstream.native_audit.coverage.pending_required_crate_originals.join(
              ", ",
            ),
        ]
      : []),
    ...item.notices.map((file) => `  ${file.source} -> ${file.file}`),
    ...(item.notices.length ? [] : ["  MISSING NOTICE FILE"]),
    "",
  ]),
].join("\n");
if (check) {
  if ((await readFile(join(output, "manifest.json"), "utf8")) !== manifestBytes)
    throw new Error("License inventory is stale; run pnpm licenses:export");
  if ((await readFile(join(output, "NOTICE.txt"), "utf8")) !== notice)
    throw new Error("License notice index is stale");
  for (const [file, bytes] of provenance)
    if (hash(await readFile(join(output, file))) !== hash(bytes))
      throw new Error("License provenance artifact checksum mismatch");
  for (const [digest] of texts)
    if (
      hash(await readFile(join(output, "licenses", digest + ".txt"))) !== digest
    )
      throw new Error("License text checksum mismatch");
} else {
  // Stage complete output before swapping the generated directory. Preserve any
  // pre-existing directory unless its manifest identifies this generator.
  await mkdir(dirname(output), { recursive: true });
  const stage = await mkdtemp(join(dirname(output), ".third-party-stage-"));
  const backup = stage + "-previous";
  let previous = false;
  try {
    await mkdir(join(stage, "licenses"));
    for (const [digest, bytes] of texts)
      await writeFile(join(stage, "licenses", digest + ".txt"), bytes);
    if (provenance.size) await mkdir(join(stage, "provenance"));
    for (const [file, bytes] of provenance)
      await writeFile(join(stage, file), bytes);
    await writeFile(join(stage, "manifest.json"), manifestBytes);
    await writeFile(join(stage, "NOTICE.txt"), notice);
    const existing = await lstat(output).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (existing) {
      if (!existing.isDirectory() || existing.isSymbolicLink())
        throw new Error("Refusing to replace an unrelated notice path");
      const prior = JSON.parse(
        await readFile(join(output, "manifest.json"), "utf8"),
      );
      if (prior.generator !== generator)
        throw new Error("Refusing to replace an unrelated notice directory");
      await rename(output, backup);
      previous = true;
    }
    try {
      await rename(stage, output);
    } catch (error) {
      if (previous) await rename(backup, output);
      throw error;
    }
    if (previous) await rm(backup, { recursive: true });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
console.log(
  `${check ? "Verified" : "Exported"} ${sorted.length} dependency versions, ${texts.size} notice texts; ${missing.length} missing package notices.`,
);
const partial = sorted.filter(
  (c) => c.upstream?.native_audit?.status === "partial",
);
if (partial.length)
  console.warn(
    "Partial binary attribution (see NOTICE.txt): " +
      partial.map((c) => c.id).join(", "),
  );
if (missing.length) {
  console.error(missing.join("\n"));
  process.exitCode = 1;
}
