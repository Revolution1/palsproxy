import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function buildUpdater(dir) {
  mkdirSync(dir, { recursive: true });
  await build({
    entryPoints: ["apps/worker/src/updater/entry.ts"],
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "browser",
    external: ["node:buffer"],
    outfile: join(dir, "worker.mjs"),
    minify: true,
  });
  const config = {
    name: "circle-updater",
    main: "worker.mjs",
    no_bundle: true,
    compatibility_date: "2026-08-06",
    compatibility_flags: ["nodejs_compat"],
    workers_dev: false,
    preview_urls: false,
    observability: { enabled: false },
    services: [{ binding: "PANEL", service: "circle" }],
    durable_objects: {
      bindings: [{ name: "UPDATES", class_name: "SiteUpdater" }],
    },
    exports: { SiteUpdater: { type: "durable-object", storage: "sqlite" } },
    vars: {
      ACCOUNT_ID: "",
      PANEL_NAME: "circle",
      PANEL_ORIGIN: "https://circle.example.invalid",
    },
  };
  writeFileSync(
    join(dir, "wrangler.jsonc"),
    JSON.stringify(config, null, 2) + "\n",
  );
}
if (import.meta.main) await buildUpdater("work/updater");
