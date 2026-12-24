import { readFileSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { gzipSync } from "node:zlib";
import { blake3 } from "@noble/hashes/blake3.js";
import { createHash } from "node:crypto";

// Match Wrangler's asset IDs so unchanged large downloads need no transfer.
const types = {
  js: "text/javascript",
  css: "text/css",
  json: "application/json",
  html: "text/html",
  png: "image/png",
  svg: "image/svg+xml",
  yaml: "application/yaml",
  md: "text/markdown",
  gz: "application/gzip",
  txt: "text/plain",
  sh: "text/x-shellscript",
};
export function assetHash(file, ext) {
  return Buffer.from(blake3(Buffer.from(file.toString("base64") + ext)))
    .toString("hex")
    .slice(0, 32);
}
export async function buildUpdate(dir, manifest, path) {
  const parts = new FormData(),
    assets = {};
  const template = JSON.parse(
    readFileSync(join(dir, "wrangler.template.jsonc")),
  );
  const { compatibility_date, compatibility_flags, exports } = template;
  const { not_found_handling, run_worker_first } = template.assets;
  const config = { not_found_handling, run_worker_first };
  let total = 0;
  for (const [name, info] of Object.entries(manifest.files)) {
    if (!/^(assets|modules)\//.test(name)) continue;
    const file = readFileSync(join(dir, name));
    if (createHash("sha256").update(file).digest("hex") !== info.sha256)
      throw Error("File changed");
    const ext = extname(name).slice(1);
    if (name.startsWith("modules/")) {
      const type =
        ext === "js"
          ? "application/javascript+module"
          : ext === "bin"
            ? "application/octet-stream"
            : "application/wasm";
      const key = name.slice(8);
      parts.set(key, new Blob([file], { type }), key);
    } else if (name === "assets/_headers" || name === "assets/_redirects") {
      config[name.slice(7)] = file.toString();
    } else {
      const hash = assetHash(file, ext);
      assets[name.slice(6)] = { hash, size: file.length };
      if (file.length > 2 * 1024 ** 2 || parts.has(hash)) continue;
      parts.set(
        hash,
        new Blob([file], { type: types[ext] ?? "application/octet-stream" }),
        hash,
      );
    }
    total += file.length;
  }
  if (total > 24 * 1024 ** 2)
    throw Error("Update exceeds the bounded in-memory upload budget");
  parts.set(
    "index",
    JSON.stringify({
      release: manifest.release,
      assets,
      config,
      metadata: { compatibility_date, compatibility_flags, exports },
    }),
  );
  const bytes = gzipSync(
    new Uint8Array(await new Response(parts).arrayBuffer()),
    { level: 9 },
  );
  if (bytes.length > 12 * 1024 ** 2) throw Error("Worker update too large");
  writeFileSync(path, bytes);
  console.log(
    "Worker update bytes",
    bytes.length,
    "uncompressed payload",
    total,
  );
}
