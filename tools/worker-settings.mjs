import { isSupabaseProject } from "../apps/worker/src/adapters/supabase-project.ts";
import { candidateVersion } from "./candidate.mts";
import { newer } from "../packages/contracts/src/release.ts";
import {
  canUpgrade,
  samePair,
} from "../packages/contracts/src/recommendations.ts";
export async function readWorker(
  account,
  token,
  request,
  path,
  allowMissing = false,
) {
  const response = await request(
    `https://api.cloudflare.com/client/v4/accounts/${account}/workers/${path}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  const body = await response.json().catch(() => null);
  if (
    allowMissing &&
    response.status === 404 &&
    body?.errors?.some((e) => e.code === 10007)
  )
    return null;
  if (!response.ok || !body?.success || !body.result)
    throw new Error(
      `Cannot read Worker ${path} (HTTP ${response.status}). Check the build token's Workers read access.`,
    );
  return body.result;
}

// Workers Builds supplies the connected name or script tag to Wrangler.
// Never infer a production target from the repository name or an unrelated project.
export async function inheritWorker(
  config,
  env,
  request = fetch,
  mode = "connected",
) {
  const {
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: token,
    WRANGLER_CI_OVERRIDE_NAME: connected,
    WRANGLER_CI_MATCH_TAG: tag,
    INSTANCE_NAME: explicit,
  } = env;
  if (explicit && connected && explicit !== connected)
    throw new Error("INSTANCE_NAME conflicts with the connected Worker");
  if (!/^[a-f0-9]{32}$/i.test(account) || !token)
    throw new Error("Missing Cloudflare account or API token");
  const get = (path, allowMissing) =>
    readWorker(account, token, request, path, allowMissing);

  let name = connected || explicit;
  if (!name && tag) {
    const matches = (await get("scripts")).filter((s) => s.tag === tag);
    if (matches.length === 1) name = matches[0].id;
  } else if (name && tag) {
    const service = await get("services/" + encodeURIComponent(name));
    if (service.default_environment?.script?.tag !== tag)
      throw new Error("Worker tag mismatch. Check INSTANCE_NAME");
  }
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name))
    throw new Error("Cannot identify connected Worker. Set INSTANCE_NAME");
  const current = await get(
    `scripts/${name}/settings`,
    mode === "install" || mode === "button",
  );
  if (!current) {
    config.name = name;
    configureProject(config, env);
    return;
  }
  if (mode === "install")
    throw new Error(
      "Worker already exists. Do not overwrite it with first-install secrets.",
    );
  const { bindings } = current;
  if (!Array.isArray(bindings)) throw new Error("Missing Worker bindings");
  if (bindings.some((b) => b.name === "DB") || env.INSTANCE_D1_ID)
    throw new Error(
      "D1 binding detected. Migrate the instance before deploying.",
    );
  if (
    mode === "upgrade" &&
    config.no_bundle &&
    !bindings.some(
      (b) => b.name === "DATA_ENCRYPTION_KEY" && b.type === "secret_text",
    )
  )
    throw Error("Missing DATA_ENCRYPTION_KEY on existing Worker");
  const updater = bindings.find((b) => b.name === "SITE_UPDATER");
  if (updater) {
    if (
      updater.type !== "service" ||
      !/^[a-z0-9][a-z0-9-]+$/.test(updater.service) ||
      updater.entrypoint ||
      (updater.environment && updater.environment !== "production") ||
      config.services
    )
      throw Error("Unsupported updater binding");
    config.services = [{ binding: "SITE_UPDATER", service: updater.service }];
  }
  const vars = {};
  for (const binding of bindings) {
    if (!Object.hasOwn(config.vars, binding.name)) continue;
    if (binding.type !== "plain_text" || typeof binding.text !== "string")
      throw new Error(`Unexpected binding type for ${binding.name}`);
    vars[binding.name] = binding.text;
  }
  if (vars.DATABASE_PROVIDER && vars.DATABASE_PROVIDER !== "postgres")
    throw new Error("Expected a Supabase Worker");
  if (
    vars.SUPABASE_URL &&
    env.INSTANCE_SUPABASE_URL &&
    vars.SUPABASE_URL !== env.INSTANCE_SUPABASE_URL
  )
    throw new Error(
      "INSTANCE_SUPABASE_URL conflicts with the connected Worker",
    );
  if (
    vars.APP_ORIGIN &&
    env.INSTANCE_ORIGIN &&
    vars.APP_ORIGIN !== env.INSTANCE_ORIGIN
  )
    throw new Error("INSTANCE_ORIGIN conflicts with the connected Worker");
  if (
    vars.DATABASE_PROVIDER &&
    !bindings.some(
      (b) => b.name === "SUPABASE_SECRET_KEY" && b.type === "secret_text",
    )
  )
    throw new Error("Missing SUPABASE_SECRET_KEY on existing Worker");
  if (
    mode === "upgrade" &&
    (!vars.DATABASE_PROVIDER || !vars.APP_ORIGIN || !vars.SUPABASE_URL)
  )
    throw new Error(
      "Cannot verify the existing Supabase instance. Check account, Worker and bindings.",
    );
  if (
    vars.DATABASE_PROVIDER &&
    (!/^[1-9]\d*$/.test(vars.AUTH_CONFIG_REVISION) ||
      !Number.isSafeInteger(Number(vars.AUTH_CONFIG_REVISION)) ||
      ![vars.AUTH_GITHUB_ENABLED, vars.AUTH_EMAIL_PASSWORD_ENABLED].every((v) =>
        ["true", "false"].includes(v),
      ))
  )
    throw new Error(
      "Check existing login settings and AUTH_CONFIG_REVISION before upgrading",
    );
  config.name = name;
  config.keep_vars = true;
  Object.assign(config.vars, vars);
  configureProject(config, env);
  return vars.AUTH_CONFIG_REVISION;
}

export function configureProject(config, env) {
  if (
    env.INSTANCE_D1_ID ||
    config.d1_databases ||
    (config.main !== "apps/worker/src/entry-supabase.ts" &&
      !(
        config.main === "modules/entry-supabase.js" && config.no_bundle === true
      ))
  )
    throw new Error("Expected a Supabase deployment");
  const vars = config.vars;
  vars.APP_ORIGIN = env.INSTANCE_ORIGIN ?? vars.APP_ORIGIN;
  vars.SUPABASE_URL = env.INSTANCE_SUPABASE_URL ?? vars.SUPABASE_URL;
  if (
    !isSupabaseProject(vars.SUPABASE_URL) ||
    vars.DATABASE_PROVIDER !== "postgres" ||
    vars.POSTGRES_FEATURE_SET !== "identity-preview" ||
    vars.DATABASE_WRITE_BUDGET_MODE !== "off"
  )
    throw new Error(
      "Configure SUPABASE_URL for an initialized Supabase project with D1 budgeting off",
    );
}

export function validateInstance(settings) {
  const keys = new Set([
    "CLOUDFLARE_ACCOUNT_ID",
    "INSTANCE_NAME",
    "INSTANCE_ORIGIN",
    "INSTANCE_SUPABASE_URL",
    "INSTANCE_AUTH",
    "INSTANCE_AUTH_REVISION",
    "INSTANCE_SCRIPT_EXECUTION_ENABLED",
    "INSTANCE_AGENT_NOTIFICATIONS_ENABLED",
    "INSTANCE_AGENT_ROLLOUT_ENABLED",
  ]);
  if (
    !settings ||
    typeof settings !== "object" ||
    Array.isArray(settings) ||
    Object.entries(settings).some(
      ([name, value]) => !keys.has(name) || typeof value !== "string",
    )
  )
    throw new Error(
      "Unknown instance field or non-string value. Check the documented instance.json fields.",
    );
  if (
    !/^[a-z0-9][a-z0-9-]*$/.test(settings.INSTANCE_NAME ?? "") ||
    !settings.INSTANCE_ORIGIN ||
    !isSupabaseProject(settings.INSTANCE_SUPABASE_URL)
  )
    throw new Error(
      "Set INSTANCE_NAME, INSTANCE_ORIGIN and a valid INSTANCE_SUPABASE_URL (20-character project ref)",
    );
}

export function configureLogin(vars, settings, existing) {
  const mode = settings.INSTANCE_AUTH;
  const revision = settings.INSTANCE_AUTH_REVISION ?? vars.AUTH_CONFIG_REVISION;
  if (
    !/^[1-9]\d*$/.test(revision) ||
    !Number.isSafeInteger(Number(revision)) ||
    Number(revision) < Number(vars.AUTH_CONFIG_REVISION)
  )
    throw new Error("Invalid INSTANCE_AUTH_REVISION");
  if (mode !== undefined) {
    if (!["github", "password", "both"].includes(mode))
      throw new Error("INSTANCE_AUTH must be github, password or both");
    const github = String(mode !== "password");
    const password = String(mode !== "github");
    if (
      existing &&
      (vars.AUTH_GITHUB_ENABLED !== github ||
        vars.AUTH_EMAIL_PASSWORD_ENABLED !== password) &&
      Number(revision) <= Number(vars.AUTH_CONFIG_REVISION)
    )
      throw new Error(
        "Changing login methods requires a higher INSTANCE_AUTH_REVISION. Keep an owner login available.",
      );
    vars.AUTH_GITHUB_ENABLED = github;
    vars.AUTH_EMAIL_PASSWORD_ENABLED = password;
  }
  vars.AUTH_CONFIG_REVISION = String(revision);
}

// A button-generated repository owns the site identity. Code, binding declarations
// and asset paths always come from the selected panel.
export function applySite(config, site) {
  if (
    site.vars.SUPABASE_URL !== "https://replace-project-reference.supabase.co"
  ) {
    config.name = site.name;
    config.vars.APP_ORIGIN = site.vars.APP_ORIGIN;
    config.vars.SUPABASE_URL = site.vars.SUPABASE_URL;
  }
}

// Live state is a guard, never a version selector. Accept an exact retry as well
// as the reviewed starting pair, including the original combined PP releases.
export async function checkDeploymentTarget(
  origin,
  lock,
  request = fetch,
  record,
  personal,
) {
  async function read(path) {
    const res = await request(new URL(path, origin), {
      redirect: "error",
      headers: { "cache-control": "no-cache" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error("Cannot verify the live site before deployment");
    return res.json();
  }
  const [panel, api, agent] = await Promise.all([
    read("/release.json"),
    read("/api/v1/capabilities"),
    read("/downloads/agent/release.json"),
  ]);
  if (
    panel.dirty !== false ||
    agent.channel !== "stable" ||
    api.release !== panel.version ||
    api.bundled_agent_version !== panel.agent_version ||
    agent.version !== panel.agent_version ||
    agent.commit !== (panel.agent_commit ?? panel.commit) ||
    !(personal
      ? matchesPersonalSite({ panel, agent }, lock, personal)
      : panel.channel === "stable" &&
        canUpgrade({ panel, agent }, lock, record))
  )
    throw Error(
      "Live panel, Worker and Agent must agree with a verified starting or target pair",
    );
  return { panel, agent };
}

// This exception is scoped to the upstream site. A fork or subscription
// updater may never promote a preview to a trusted starting version.
export function matchesPersonalSite(live, lock, target) {
  const { panel, agent } = live;
  const trial = target.channel === "preview";
  if (panel.channel === "stable")
    return trial
      ? samePair(live, lock) &&
          panel.deployment_sha256 === target.deployment_sha256
      : canUpgrade(live, lock);
  if (
    panel.channel !== "preview" ||
    panel.deployment_commit !== panel.commit ||
    agent.commit !== lock.agent.commit ||
    agent.version !== lock.agent.version
  )
    return false;
  const stable = target.version.split("-")[0];
  try {
    candidateVersion("v" + panel.version, stable);
  } catch {
    return false;
  }
  // A site may have opted out after an earlier RC of this same release.
  // Only the verified stable lock can advance it past a skipped candidate.
  if (!trial)
    return (
      panel.commit === target.commit ||
      (target.version === lock.panel.version &&
        target.commit === lock.panel.commit &&
        target.agent_version === lock.agent.version &&
        target.agent_commit === lock.agent.commit &&
        lock.from.panel.version !== target.version &&
        lock.from.agent.commit === agent.commit &&
        lock.from.agent.version === agent.version)
    );
  return (
    panel.deployment_sha256 === target.deployment_sha256 &&
    (newer(target.version, panel.version) ||
      (target.version === panel.version && target.commit === panel.commit))
  );
}

export function configureOrigin(config) {
  const origin = new URL(config.vars.APP_ORIGIN);
  if (
    origin.protocol !== "https:" ||
    origin.port ||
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

  return origin;
}
export function validateInstallSecrets(vars, data) {
  const keys = ["DATA_ENCRYPTION_KEY", "SETUP_SECRET", "SUPABASE_SECRET_KEY"];
  if (vars.AUTH_GITHUB_ENABLED === "true")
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

export async function servingVersion(env, request = fetch) {
  const {
    INSTANCE_NAME: name,
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: token,
  } = env;
  if (
    !/^[a-f0-9]{32}$/i.test(account) ||
    !/^[a-z0-9][a-z0-9-]*$/.test(name) ||
    !token
  )
    throw Error("Missing site");
  const response = await request(
    "https://api.cloudflare.com/client/v4/accounts/" +
      account +
      "/workers/scripts/" +
      name +
      "/deployments",
    {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  const data = await response.json();
  if (!response.ok || !data.success) throw Error("Cannot verify traffic");
  if (
    data.result.deployments.some(
      (d) => !Number.isFinite(Date.parse(d.created_on)),
    )
  )
    throw Error("Unknown deployment order");
  const [latest, previous] = data.result.deployments.sort(
    (a, b) => Date.parse(b.created_on) - Date.parse(a.created_on),
  );
  if (
    previous &&
    Date.parse(previous.created_on) === Date.parse(latest.created_on)
  )
    throw Error("Unknown deployment order");
  if (latest?.versions?.length !== 1 || latest.versions[0].percentage !== 100)
    throw Error("Unconfirmed traffic");
  const worker = latest.versions[0].version_id;
  if (!worker) throw Error("Unknown Worker version");
  return worker;
}
