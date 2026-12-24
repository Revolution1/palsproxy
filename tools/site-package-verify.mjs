// Shipped as verify.mjs. Check the release attestation BEFORE running package code.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";

export function packageName(record) {
  return (
    "palsproxy-v" +
    record.panel.version +
    "-agent-v" +
    record.agent.version +
    "-" +
    record.deployment_sha256 +
    ".tar.gz"
  );
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function inventory(dir) {
  const files = {};
  for (const entry of readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    const path = join(entry.parentPath, entry.name);
    const name = relative(dir, path).replaceAll("\\", "/");
    if (
      entry.name.startsWith(".") ||
      entry.name === "__proto__" ||
      /[\r\n\\]/.test(entry.name) ||
      (!entry.isDirectory() && !entry.isFile())
    )
      throw Error("Unexpected package entry: " + name);
    if (entry.isFile() && name !== "manifest.json") {
      const bytes = readFileSync(path);
      files[name] = { bytes: bytes.length, sha256: sha256(bytes) };
    }
  }
  return files;
}

export function verifyPackage(dir) {
  const json = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const manifest = json("manifest.json");
  const files = inventory(dir);
  if (manifest.format !== 1 || !isDeepStrictEqual(files, manifest.files))
    throw Error("Package contents differ from the manifest");
  const lock = json("pp.lock.json");
  const info = json("assets/release.json");
  const agent = json("assets/downloads/agent/release.json");
  if (
    !isDeepStrictEqual(info, manifest.release) ||
    info.channel !== "stable" ||
    info.dirty !== false ||
    !/^[a-f0-9]{40}$/.test(info.deployment_commit) ||
    info.deployment_sha256 !== files["pp.lock.json"].sha256 ||
    info.version !== lock.panel.version ||
    info.commit !== lock.panel.commit ||
    json("wrangler.template.jsonc").vars.BUNDLED_AGENT_VERSION !==
      info.agent_version ||
    info.agent_version !== lock.agent.version ||
    info.agent_commit !== lock.agent.commit ||
    agent.version !== info.agent_version ||
    agent.commit !== info.agent_commit ||
    agent.channel !== "stable"
  )
    throw Error("Package release identity mismatch");
  for (const [name, digest] of Object.entries(lock.sha256)) {
    if (files["assets/downloads/agent/" + name]?.sha256 !== digest)
      throw Error("Missing or changed Agent asset: " + name);
  }
  for (const arch of ["amd64", "arm64"]) {
    const name = "palsproxy-agent-linux-" + arch + ".tar.gz";
    const digest = lock.sha256[name];
    if (
      !/^[a-f0-9]{64}$/.test(digest) ||
      agent.sha256?.[arch] !== digest ||
      files["assets/downloads/agent/sha256/" + digest + "/" + name]?.sha256 !==
        digest
    )
      throw Error("Missing or changed Agent digest path: " + arch);
  }
  return manifest;
}

if (import.meta.main) {
  const { release } = verifyPackage(import.meta.dirname);
  console.log(
    "Verified package contents",
    release.version,
    release.agent_version,
    release.deployment_sha256,
  );
}
