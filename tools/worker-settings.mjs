// Workers Builds supplies the connected name or script tag to Wrangler.
// Never infer a production target from the repository name or the first D1.
export async function inheritWorker(config, env, request = fetch) {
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
    throw new Error("Missing Workers Builds account or API token");
  async function get(path) {
    const response = await request(
      `https://api.cloudflare.com/client/v4/accounts/${account}/workers/${path}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    const body = response.ok && (await response.json());
    if (!body.success || !body.result)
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
  const { bindings } = await get(`scripts/${name}/settings`);
  if (!Array.isArray(bindings)) throw new Error("Missing Worker bindings");
  const db = config.d1_databases.find((b) => b.binding === "DB");
  const targets = bindings.filter((b) => b.name === "DB");
  const [target] = targets;
  const id = target?.database_id ?? target?.id;
  if (targets.length > 1 || (target && (target.type !== "d1" || !id)))
    throw new Error("Invalid Worker DB binding");
  if (env.INSTANCE_D1_ID && id && env.INSTANCE_D1_ID !== id)
    throw new Error("INSTANCE_D1_ID conflicts with the connected DB");
  const vars = {};
  for (const binding of bindings) {
    if (
      !Object.hasOwn(config.vars, binding.name) &&
      ![
        "SUPABASE_URL",
        "SUPABASE_IDENTITY_FUNCTION",
        "POSTGRES_OPTIONS_JSON",
        "POSTGRES_FEATURE_SET",
      ].includes(binding.name)
    )
      continue;
    if (binding.type !== "plain_text" || typeof binding.text !== "string")
      throw new Error(`Unexpected binding type for ${binding.name}`);
    vars[binding.name] = binding.text;
  }
  if (vars.DATABASE_PROVIDER === "postgres") {
    if (
      id ||
      env.INSTANCE_D1_ID ||
      !vars.APP_ORIGIN ||
      (env.INSTANCE_ORIGIN && env.INSTANCE_ORIGIN !== vars.APP_ORIGIN) ||
      !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(vars.SUPABASE_URL) ||
      !bindings.some(
        (b) => b.name === "SUPABASE_SECRET_KEY" && b.type === "secret_text",
      ) ||
      vars.DATABASE_WRITE_BUDGET_MODE !== "off" ||
      vars.POSTGRES_FEATURE_SET !== "identity-preview"
    )
      throw new Error("Invalid Supabase production bindings");
    config.name = name;
    config.keep_vars = true;
    config.main = "apps/worker/src/entry-supabase.ts";
    delete config.d1_databases;
    Object.assign(config.vars, vars);
    return vars.AUTH_CONFIG_REVISION;
  }
  if (vars.DATABASE_PROVIDER && vars.DATABASE_PROVIDER !== "d1")
    throw new Error("Only D1 instances support this deployment path");
  if (!id && (vars.APP_ORIGIN || vars.DATABASE_PROVIDER))
    throw new Error(
      "Existing instance has no DB binding. Restore it before deploying",
    );
  config.name = name;
  config.keep_vars = true;
  Object.assign(config.vars, vars);
  db.database_id = id ?? env.INSTANCE_D1_ID;
  config.vars.APP_ORIGIN = env.INSTANCE_ORIGIN ?? vars.APP_ORIGIN;
  if (!db.database_id || !config.vars.APP_ORIGIN)
    throw new Error(
      "Missing DB or APP_ORIGIN. For a new Worker set INSTANCE_D1_ID and INSTANCE_ORIGIN",
    );
  delete db.database_name;
  return vars.AUTH_CONFIG_REVISION;
}
