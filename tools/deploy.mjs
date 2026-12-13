import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { experimental_readRawConfig } from "wrangler";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--dry-run"))
  throw new Error("Usage: pnpm run deploy [--dry-run]");
const dry = args.length === 1;
const { WORKERS_CI_BRANCH, INSTANCE_BRANCH = "main" } = process.env;
if (!dry && WORKERS_CI_BRANCH !== INSTANCE_BRANCH)
  throw new Error("Remote deployment requires the configured Workers Builds production branch");
const { INSTANCE_NAME, INSTANCE_ORIGIN, INSTANCE_D1_ID } = process.env;
const { rawConfig: config } = experimental_readRawConfig({ config: "wrangler.jsonc" });
const db = config.d1_databases.find((item) => item.binding === "DB");

// The deploy button fills the cloned config. Forks keep the upstream file unchanged.
const fork = [INSTANCE_NAME, INSTANCE_ORIGIN, INSTANCE_D1_ID].some(v => v !== undefined);
if (fork) {
  if (!INSTANCE_NAME || !INSTANCE_ORIGIN || !INSTANCE_D1_ID)
    throw new Error("Set INSTANCE_NAME, INSTANCE_ORIGIN and INSTANCE_D1_ID together");
  config.name = INSTANCE_NAME;
  config.vars.APP_ORIGIN = INSTANCE_ORIGIN;
  db.database_id = INSTANCE_D1_ID;
  delete db.database_name;
}
const scripts = process.env.INSTANCE_SCRIPT_EXECUTION_ENABLED;
if (scripts !== undefined) {
  if (scripts !== "true" && scripts !== "false")
    throw new Error("INSTANCE_SCRIPT_EXECUTION_ENABLED must be true or false");
  config.vars.SCRIPT_EXECUTION_ENABLED = scripts;
}
const origin = new URL(config.vars.APP_ORIGIN);
if (origin.protocol !== "https:" || origin.origin !== config.vars.APP_ORIGIN ||
    origin.hostname.endsWith(".example.com") || !/^[a-z0-9][a-z0-9-]*$/.test(config.name) ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(db.database_id) ||
    db.database_id === "00000000-0000-0000-0000-000000000000")
  throw new Error("Configure a Worker name, canonical HTTPS APP_ORIGIN and D1 database ID");
if (!origin.hostname.endsWith(".workers.dev")) {
  config.workers_dev = false;
  config.routes = [{ pattern: origin.hostname, custom_domain: true }];
} else if (!origin.hostname.startsWith(config.name + ".")) {
  throw new Error("Worker name does not match workers.dev origin");
}

// Review new migrations before admitting them to unattended upgrades.
const reviewed = "0142_smart_routing.sql";
const files = readdirSync(db.migrations_dir).filter(name => name.endsWith(".sql")).sort();
if (files.at(-1) !== reviewed)
  throw new Error("Review D1 migrations before enabling automatic deployment");

const path = `.instance-${randomUUID()}.jsonc`;
function run(...command) {
  const result = spawnSync("wrangler", [...command, "--config", path], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Wrangler ${command[0]} failed`);
}
writeFileSync(path, JSON.stringify(config), { mode: 0o600, flag: "wx" });
try {
  run("deploy", "--dry-run");
  if (!dry) {
    run("d1", "migrations", "apply", "DB", "--remote");
    run("deploy");
  }
} finally {
  unlinkSync(path);
}
