import { verifyBuild } from "./release.mts";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { experimental_readRawConfig } from "wrangler";

import { configureProject, inheritWorker } from "./worker-settings.mjs";
import { parseArgs } from "node:util";
const { values: args } = parseArgs({
  options: {
    instance: { type: "string" },
    "install-secrets": { type: "string" },
    "dry-run": { type: "boolean" },
    apply: { type: "boolean" },
  },
});
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error("Cannot read deployment JSON. Check path and JSON syntax.");
  }
}
const { WORKERS_CI_BRANCH, INSTANCE_BRANCH = "main" } = process.env;
const local = args.instance !== undefined;
const secrets = args["install-secrets"];
if (
  (local && WORKERS_CI_BRANCH !== undefined) ||
  (args.apply && (!local || args["dry-run"])) ||
  (secrets !== undefined && (!local || !secrets.endsWith(".json")))
)
  throw new Error(
    "Local deployment uses --instance FILE [--apply] [--install-secrets FILE.json] outside Workers Builds",
  );
const dry = local ? !args.apply : args["dry-run"];
if (
  !local &&
  !dry &&
  (!WORKERS_CI_BRANCH || WORKERS_CI_BRANCH !== INSTANCE_BRANCH)
)
  throw new Error(
    "Remote deployment requires the configured Workers Builds production branch",
  );
const settings = local ? readJson(args.instance) : process.env;
const { INSTANCE_NAME } = settings;
const { rawConfig: config } = experimental_readRawConfig({
  config: "wrangler.jsonc",
});
if (local) {
  if (
    !/^[a-f0-9]{32}$/i.test(settings.CLOUDFLARE_ACCOUNT_ID) ||
    (process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_ACCOUNT_ID !== settings.CLOUDFLARE_ACCOUNT_ID)
  )
    throw new Error("Missing or conflicting Cloudflare account ID");
  config.account_id = settings.CLOUDFLARE_ACCOUNT_ID;
}
// Button clones have concrete project settings. Generic forks inherit the connected Worker.
let activeRevision;
if (
  !local &&
  WORKERS_CI_BRANCH &&
  config.vars.SUPABASE_URL === "https://replace-project-reference.supabase.co"
) {
  activeRevision = await inheritWorker(config, settings);
} else {
  if (
    local &&
    (!INSTANCE_NAME ||
      !settings.INSTANCE_ORIGIN ||
      !settings.INSTANCE_SUPABASE_URL)
  )
    throw new Error(
      "Set INSTANCE_NAME, INSTANCE_ORIGIN and INSTANCE_SUPABASE_URL together",
    );
  config.name = INSTANCE_NAME ?? config.name;
  configureProject(config, settings);
}
const {
  AUTH_GITHUB_ENABLED: previousGithub,
  AUTH_EMAIL_PASSWORD_ENABLED: previousPassword,
  AUTH_CONFIG_REVISION: previousRevision,
} = config.vars;
const mode = settings.INSTANCE_AUTH;
if (mode !== undefined) {
  if (!["github", "password", "both"].includes(mode))
    throw new Error("INSTANCE_AUTH must be github, password or both");
  config.vars.AUTH_GITHUB_ENABLED = String(mode !== "password");
  config.vars.AUTH_EMAIL_PASSWORD_ENABLED = String(mode !== "github");
}
const revision = settings.INSTANCE_AUTH_REVISION;
if (revision !== undefined) {
  if (
    !/^[1-9]\d*$/.test(revision) ||
    !Number.isSafeInteger(Number(revision)) ||
    Number(revision) < Number(previousRevision)
  )
    throw new Error("Invalid INSTANCE_AUTH_REVISION");
  config.vars.AUTH_CONFIG_REVISION = String(revision);
}
if (secrets) {
  if (process.platform !== "win32" && statSync(secrets).mode & 0o077)
    throw new Error("Install secrets must be private (chmod 600)");
  const data = readJson(secrets);
  const keys = ["DATA_ENCRYPTION_KEY", "SETUP_SECRET", "SUPABASE_SECRET_KEY"];
  if (config.vars.AUTH_GITHUB_ENABLED === "true")
    keys.push("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET");
  if (
    !data ||
    Object.keys(data).length !== keys.length ||
    keys.some((k) => typeof data[k] !== "string" || !data[k].trim()) ||
    !data.SUPABASE_SECRET_KEY.startsWith("sb_secret_") ||
    !/^[a-f0-9]{64}$/.test(data.DATA_ENCRYPTION_KEY) ||
    data.SETUP_SECRET.length < 32 ||
    data.SETUP_SECRET.length > 256 ||
    data.SETUP_SECRET === data.DATA_ENCRYPTION_KEY
  )
    throw new Error(
      "Invalid first-install secrets. Check keys for the selected login mode.",
    );
}
const scripts = settings.INSTANCE_SCRIPT_EXECUTION_ENABLED;
if (scripts !== undefined) {
  if (scripts !== "true" && scripts !== "false")
    throw new Error("INSTANCE_SCRIPT_EXECUTION_ENABLED must be true or false");
  config.vars.SCRIPT_EXECUTION_ENABLED = scripts;
}
if (
  activeRevision !== undefined &&
  (config.vars.AUTH_GITHUB_ENABLED !== previousGithub ||
    config.vars.AUTH_EMAIL_PASSWORD_ENABLED !== previousPassword) &&
  Number(config.vars.AUTH_CONFIG_REVISION) <= Number(previousRevision)
)
  throw new Error(
    "Changing login methods requires a higher INSTANCE_AUTH_REVISION",
  );
if (
  settings.WRANGLER_CI_OVERRIDE_NAME &&
  settings.WRANGLER_CI_OVERRIDE_NAME !== config.name
)
  throw new Error("Worker name differs from the connected Worker");

const origin = new URL(config.vars.APP_ORIGIN);
if (
  origin.protocol !== "https:" ||
  origin.origin !== config.vars.APP_ORIGIN ||
  origin.hostname.endsWith(".example.com") ||
  !/^[a-z0-9][a-z0-9-]*$/.test(config.name)
)
  throw new Error("Configure a Worker name and canonical HTTPS APP_ORIGIN");
if (!origin.hostname.endsWith(".workers.dev")) {
  config.workers_dev = false;
  config.routes = [{ pattern: origin.hostname, custom_domain: true }];
} else if (!origin.hostname.startsWith(config.name + ".")) {
  throw new Error("Worker name does not match workers.dev origin");
}

const release = verifyBuild();
// Use this deployment's verified assets, never a binding from a prior release.
config.vars.BUNDLED_AGENT_VERSION = release.agent_version ?? "";
for (const name of ["AGENT_NOTIFICATIONS_ENABLED", "AGENT_ROLLOUT_ENABLED"]) {
  const value = settings["INSTANCE_" + name] ?? config.vars[name] ?? "true";
  if (value !== "true" && value !== "false")
    throw new Error("Invalid " + name);
  config.vars[name] = value;
}
const message = [release.channel, "v" + release.version, release.commit, release.dirty ? "(dirty)" : ""].join(" ").trim();
const path = `.instance-${randomUUID()}.jsonc`;
function run(...command) {
  const result = spawnSync("wrangler", [...command, "--config", path], {
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Wrangler ${command[0]} failed`);
}
writeFileSync(path, JSON.stringify(config), { mode: 0o600, flag: "wx" });
try {
  run("deploy", "--dry-run");
  if (!dry) {
    run("deploy", "--message", message, ...(secrets ? ["--secrets-file", secrets] : []));
  }
} finally {
  unlinkSync(path);
}
