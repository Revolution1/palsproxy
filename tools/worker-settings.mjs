// Workers Builds supplies the connected name or script tag to Wrangler.
// Never infer a production target from the repository name or an unrelated project.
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
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(vars.SUPABASE_URL) ||
    vars.DATABASE_PROVIDER !== "postgres" ||
    vars.POSTGRES_FEATURE_SET !== "identity-preview" ||
    vars.DATABASE_WRITE_BUDGET_MODE !== "off"
  )
    throw new Error(
      "Configure SUPABASE_URL for an initialized Supabase project with D1 budgeting off",
    );
}
