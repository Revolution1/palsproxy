import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import type { TestContext } from "node:test";
import type { Bindings } from "../../src/types.ts";
import { postgresDatabase } from "../../src/adapters/postgres-driver.ts";
import { isSupabaseProject } from "../../src/adapters/supabase-project.ts";

function setting(name: string) {
  const value = process.env["RC_" + name];
  if (!value) throw Error("Missing RC_" + name);
  return value;
}

// Require an explicit, empty sandbox project before the first write.
export async function candidateDatabase(t: TestContext) {
  if (
    process.env.GITHUB_ACTIONS !== "true" ||
    process.env.GITHUB_REF !== "refs/tags/" + process.env.PP_RC_TAG
  )
    throw Error("Cloud testing requires a candidate dispatch");
  const url = setting("DATABASE_URL"),
    ca = setting("DATABASE_CA"),
    project = setting("SUPABASE_URL");
  const dbURL = new URL(url);
  if (
    !isSupabaseProject(project) ||
    !setting("SUPABASE_SECRET_KEY").startsWith("sb_secret_") ||
    dbURL.username !== "postgres." + new URL(project).hostname.split(".")[0] ||
    !dbURL.hostname.endsWith(".pooler.supabase.com") ||
    dbURL.protocol !== "postgresql:" ||
    !/^[a-f0-9]{32}$/.test(setting("CF_ACCOUNT_ID")) ||
    !setting("CF_API_TOKEN")
  )
    throw Error("Invalid release environment");
  const db = postgresDatabase({
    url,
    ca,
    schema: "palsproxy_rc_sandbox",
    statementTimeoutMs: 8000,
    lockTimeoutMs: 3000,
    connectTimeoutMs: 15000,
  });
  try {
    const check = await db.read((tx) =>
      tx.first(`SELECT to_regnamespace('palsproxy_rc_sandbox') IS NOT NULL
      AND to_regnamespace('palsproxy') IS NULL
      AND to_regprocedure('public.palsproxy_identity_v1(text,jsonb,text)') IS NULL AS isolated`),
    );
    if (check?.isolated !== true)
      throw Error(
        "Missing isolated database marker or live installation found",
      );
  } finally {
    await db.dispose();
  }
  const dir = mkdtempSync(join(tmpdir(), "rc-db-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  delete process.env.PALSPROXY_TEST_PG_PROXY;
  process.env.PALSPROXY_TEST_POSTGRES_ENV = join(dir, "database.env");
  writeFileSync(join(dir, "supabase-ca.crt"), ca, { mode: 0o600 });
  writeFileSync(
    process.env.PALSPROXY_TEST_POSTGRES_ENV,
    "DATABASE_URL=" + JSON.stringify(url) + "\n",
    { mode: 0o600 },
  );
}

export async function candidateWorker(
  t: TestContext,
  env: Bindings,
  fn: string,
) {
  const account = setting("CF_ACCOUNT_ID"),
    token = setting("CF_API_TOKEN");
  const control = async (path: string, method = "GET") =>
    fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
        account +
        "/workers/" +
        path,
      {
        method,
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
  const subdomain = (await (await control("subdomain")).json()).result
    ?.subdomain;
  if (typeof subdomain !== "string" || !/^[a-z0-9-]+$/.test(subdomain))
    throw Error("Missing workers.dev subdomain");
  const name = "palsproxy-rc-" + randomBytes(10).toString("hex");
  const path = "scripts/" + name;
  const origin = "https://" + name + "." + subdomain + ".workers.dev";
  const absent = async () => {
    const r = await control(path);
    return (
      r.status === 404 &&
      (await r.json()).errors?.some((e: { code: number }) => e.code === 10007)
    );
  };
  if (!(await absent())) throw Error("Cannot confirm unused candidate name");
  const dir = mkdtempSync(join(tmpdir(), "rc-worker-"));
  t.after(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (!(await absent())) {
      const r = await control(path, "DELETE");
      if (!r.ok || !(await absent()))
        throw Error("Candidate Worker cleanup pending");
    }
  });
  const site = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  const secrets = join(dir, "secrets.json"),
    config = join(dir, "wrangler.jsonc");
  writeFileSync(
    secrets,
    JSON.stringify({
      SETUP_SECRET: env.SETUP_SECRET,
      DATA_ENCRYPTION_KEY: env.DATA_ENCRYPTION_KEY,
      SUPABASE_SECRET_KEY: setting("SUPABASE_SECRET_KEY"),
    }),
    { mode: 0o600 },
  );
  // Allowlist the bindings. No production routes, triggers, DOs or notification keys.
  writeFileSync(
    config,
    JSON.stringify({
      name,
      account_id: account,
      workers_dev: true,
      preview_urls: false,
      main: resolve(site.main),
      compatibility_date: site.compatibility_date,
      rules: site.rules,
      observability: { enabled: false },
      assets: { ...site.assets, directory: resolve("apps/web/dist") },
      vars: {
        APP_ORIGIN: origin,
        BUNDLED_AGENT_VERSION: env.BUNDLED_AGENT_VERSION,
        DATABASE_PROVIDER: "postgres",
        DATABASE_WRITE_BUDGET_MODE: "off",
        DISTRIBUTION_IP_MODE: "cloudflare",
        POSTGRES_FEATURE_SET: "identity-preview",
        POSTGRES_OPTIONS_JSON: '{"transport":"supabase_rpc"}',
        SUPABASE_IDENTITY_FUNCTION: fn,
        SUPABASE_URL: setting("SUPABASE_URL"),
        AUTH_EMAIL_PASSWORD_ENABLED: "true",
        AUTH_GITHUB_ENABLED: "false",
        AUTH_CONFIG_REVISION: "1",
        AGENT_NOTIFICATIONS_ENABLED: "false",
        AGENT_ROLLOUT_ENABLED: "false",
        SCRIPT_EXECUTION_ENABLED: "false",
      },
    }),
    { mode: 0o600 },
  );
  const deploy = spawnSync(
    "wrangler",
    ["deploy", "--config", config, "--secrets-file", secrets],
    {
      timeout: 120000,
      stdio: "ignore",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CLOUDFLARE_API_TOKEN: token,
        CLOUDFLARE_ACCOUNT_ID: account,
        WRANGLER_SEND_METRICS: "false",
        CI: "true",
      },
    },
  );
  if (deploy.status !== 0) throw Error("Candidate Worker deploy failed");
  return {
    origin,
    send: (request: Request) =>
      fetch(request, { signal: AbortSignal.timeout(30000) }),
  };
}
