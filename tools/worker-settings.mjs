import { isSupabaseProject } from "../apps/worker/src/adapters/supabase-project.ts";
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
  async function get(path, allowMissing = false) {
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
    config.main !== "apps/worker/src/entry-supabase.ts"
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
export async function checkDeploymentTarget(origin, lock, request = fetch) {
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
  const matches = (pair) =>
    panel.version === pair.panel.version &&
    panel.commit === pair.panel.commit &&
    agent.version === pair.agent.version &&
    agent.commit === pair.agent.commit;
  if (
    panel.dirty !== false ||
    panel.channel !== "stable" ||
    agent.channel !== "stable" ||
    api.release !== panel.version ||
    api.bundled_agent_version !== panel.agent_version ||
    agent.version !== panel.agent_version ||
    agent.commit !== (panel.agent_commit ?? panel.commit) ||
    (!matches(lock.from) && !matches(lock))
  )
    throw Error(
      "Live panel, Worker and Agent must agree with the starting or target pair in pp.lock.json",
    );
}
