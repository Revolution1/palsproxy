import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  servingVersion,
  applySite,
  checkDeploymentTarget,
  configureProject,
  inheritWorker,
  configureLogin,
  validateInstance,
} from "./worker-settings.mjs";

const template = () =>
  JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url)));
const env = {
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: "test-only",
  WRANGLER_CI_OVERRIDE_NAME: "circle",
};
const id = "11111111-1111-1111-1111-111111111111";
const db = { name: "DB", type: "d1", database_id: id };
const origin = {
  name: "APP_ORIGIN",
  type: "plain_text",
  text: "https://circle.example.org",
};
const ok = (result) => Response.json({ success: true, result });
const bindings =
  (...items) =>
  async () =>
    ok({ bindings: items });

const pg = [
  origin,
  { name: "AUTH_GITHUB_ENABLED", type: "plain_text", text: "true" },
  { name: "AUTH_EMAIL_PASSWORD_ENABLED", type: "plain_text", text: "false" },
  { name: "AUTH_CONFIG_REVISION", type: "plain_text", text: "1" },
  { name: "SUPABASE_SECRET_KEY", type: "secret_text" },
  { name: "DATABASE_PROVIDER", type: "plain_text", text: "postgres" },
  {
    name: "SUPABASE_URL",
    type: "plain_text",
    text: "https://abcdefghijklmnopqrst.supabase.co",
  },
];
test("connected build inherits the exact DB and runtime settings without copying secrets", async () => {
  const config = template();
  const vars = {
    SCRIPT_EXECUTION_ENABLED: "true",
    AUTH_GITHUB_ENABLED: "false",
    AUTH_EMAIL_PASSWORD_ENABLED: "true",
    AUTH_CONFIG_REVISION: "7",
    DEPLOYMENT_RESOURCE_PROFILE: "paid",
  };
  const revision = await inheritWorker(config, env, async (url, options) => {
    assert.ok(url.endsWith("/workers/scripts/circle/settings"));
    assert.equal(options.redirect, "error");
    return ok({
      bindings: [
        { ...db, name: "OTHER", database_id: "other" },
        ...pg,
        ...Object.entries(vars).map(([name, text]) => ({
          name,
          type: "plain_text",
          text,
        })),
        { name: "SETUP_SECRET", type: "secret_text" },
        { name: "CUSTOM", type: "plain_text", text: "private" },
      ],
    });
  });
  assert.equal(config.name, "circle");
  assert.equal(config.d1_databases, undefined);
  assert.equal(config.vars.APP_ORIGIN, origin.text);
  assert.equal(revision, "7");
  for (const [key, value] of Object.entries(vars))
    assert.equal(config.vars[key], value);
  assert.equal(config.keep_vars, true);
  assert(!("SETUP_SECRET" in config.vars || "CUSTOM" in config.vars));
});

test("tag lookup requires an exact match, explicit name cannot redirect a build", async () => {
  const config = template();
  const byTag = {
    ...env,
    WRANGLER_CI_OVERRIDE_NAME: undefined,
    WRANGLER_CI_MATCH_TAG: "expected",
  };
  await inheritWorker(config, byTag, async (url) =>
    url.endsWith("/scripts")
      ? ok([
          { id: "wrong", tag: "other" },
          { id: "circle", tag: "expected" },
        ])
      : ok({ bindings: pg }),
  );
  assert.equal(config.name, "circle");
  await assert.rejects(
    inheritWorker(template(), byTag, async () => ok([])),
    /INSTANCE_NAME/,
  );
  await assert.rejects(
    inheritWorker(template(), { ...env, INSTANCE_NAME: "wrong" }, bindings()),
    /conflicts/,
  );
  await assert.rejects(
    inheritWorker(template(), { ...byTag, INSTANCE_NAME: "wrong" }, async () =>
      ok({ default_environment: { script: { tag: "other" } } }),
    ),
    /tag mismatch/,
  );
});

test("reject incompatible, incomplete or redirected installations", async () => {
  await assert.rejects(
    inheritWorker(
      template(),
      env,
      async () => new Response(null, { status: 403 }),
    ),
    /403/,
  );
  for (const list of [
    [...pg, db],
    pg.filter((b) => b.type !== "secret_text"),
    [origin],
    [],
  ])
    await assert.rejects(inheritWorker(template(), env, bindings(...list)));
  await assert.rejects(
    inheritWorker(
      template(),
      { ...env, INSTANCE_SUPABASE_URL: "https://other.supabase.co" },
      bindings(...pg),
    ),
    /conflicts/,
  );
});
test("button template uses only Supabase, with secrets outside tracked config", () => {
  const config = template();
  assert.equal(config.main, "apps/worker/src/entry-supabase.ts");
  assert.equal(config.vars.DATABASE_WRITE_BUDGET_MODE, "off");
  assert.equal(config.d1_databases, undefined);
  assert.equal(config.vars.SUPABASE_SECRET_KEY, undefined);
  const { cloudflare } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.ok(cloudflare.bindings.SUPABASE_URL.description);
  assert.ok(cloudflare.bindings.SUPABASE_SECRET_KEY.description);
  assert.doesNotMatch(JSON.stringify(cloudflare.bindings), /\bD1\b/);
  assert.match(
    readFileSync(new URL("../.dev.vars.example", import.meta.url), "utf8"),
    /^SUPABASE_SECRET_KEY=/m,
  );
  assert.throws(() => configureProject(config, {}), /SUPABASE_URL/);
  config.vars.APP_ORIGIN = origin.text;
  config.vars.SUPABASE_URL = "https://abcdefghijklmnopqrst.supabase.co";
  configureProject(config, {});
  for (const url of [
    "https://circle.supabase.co",
    "https://abcdefghijklmnopqrstu.supabase.co",
    "https://abcdefghijklmnopqrst.supabase.co.evil.com",
    "https://user@abcdefghijklmnopqrst.supabase.co",
    "http://abcdefghijklmnopqrst.supabase.co",
  ])
    assert.throws(
      () => configureProject(template(), { INSTANCE_SUPABASE_URL: url }),
      /SUPABASE_URL/,
    );
});
test("empty fork uses explicit project and origin", async () => {
  const config = template();
  await inheritWorker(
    config,
    {
      ...env,
      INSTANCE_ORIGIN: origin.text,
      INSTANCE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
    },
    bindings(),
  );
  assert.equal(config.vars.APP_ORIGIN, origin.text);
  assert.equal(
    config.vars.SUPABASE_URL,
    "https://abcdefghijklmnopqrst.supabase.co",
  );
});

test("local install rejects occupied Workers and errors other than a missing script", async () => {
  const install = {
    ...env,
    INSTANCE_ORIGIN: origin.text,
    INSTANCE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
  };
  await assert.rejects(
    inheritWorker(template(), install, bindings(), "install"),
    /already exists/,
  );
  await assert.rejects(
    inheritWorker(
      template(),
      install,
      async () => new Response(null, { status: 404 }),
      "install",
    ),
    /404/,
  );
  await inheritWorker(
    template(),
    install,
    async () => Response.json({ errors: [{ code: 10007 }] }, { status: 404 }),
    "install",
  );
  await assert.rejects(
    inheritWorker(template(), install, bindings(), "upgrade"),
    /existing Supabase/,
  );
});

test("upgrade keeps settings and compares login revision against the connected instance", async () => {
  const cfg = template();
  const settings = {
    INSTANCE_NAME: "circle",
    INSTANCE_ORIGIN: origin.text,
    INSTANCE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
  };
  validateInstance(settings);
  assert.throws(
    () => validateInstance({ ...settings, SITE_DNS_ENABLED: "true" }),
    /Unknown instance/,
  );
  const revision = await inheritWorker(
    cfg,
    { ...env, ...settings },
    bindings(
      ...pg,
      {
        name: "DATABASE_LIMITS_JSON",
        type: "plain_text",
        text: '{"agent_limit":12}',
      },
      { name: "SITE_DNS_ENABLED", type: "plain_text", text: "true" },
    ),
    "upgrade",
  );
  assert.equal(cfg.keep_vars, true);
  assert.equal(cfg.vars.DATABASE_LIMITS_JSON, '{"agent_limit":12}');
  assert.equal(revision, "1");
  assert.throws(
    () => configureLogin(cfg.vars, { INSTANCE_AUTH: "both" }, true),
    /higher/,
  );
  configureLogin(
    cfg.vars,
    { INSTANCE_AUTH: "both", INSTANCE_AUTH_REVISION: "2" },
    true,
  );
  assert.equal(cfg.vars.AUTH_EMAIL_PASSWORD_ENABLED, "true");
  assert.throws(
    () => configureLogin(cfg.vars, { INSTANCE_AUTH_REVISION: "1" }, true),
    /Invalid/,
  );
});

test("a button copy retains its identity but uses the locked panel code and assets", () => {
  const site = template(),
    panel = template();
  site.name = "circle";
  site.vars.APP_ORIGIN = origin.text;
  site.vars.SUPABASE_URL = "https://abcdefghijklmnopqrst.supabase.co";
  site.main = "other.ts";
  site.vars.AUTH_CONFIG_REVISION = "99";
  applySite(panel, site);
  assert.equal(panel.name, site.name);
  assert.equal(panel.vars.APP_ORIGIN, origin.text);
  assert.equal(panel.vars.SUPABASE_URL, site.vars.SUPABASE_URL);
  assert.equal(panel.main, template().main);
  assert.equal(
    panel.vars.AUTH_CONFIG_REVISION,
    template().vars.AUTH_CONFIG_REVISION,
  );
  applySite(panel, template());
  assert.equal(panel.name, site.name);
});

test("live checks allow only the reviewed starting pair or an exact retry", async () => {
  const v1 = { version: "0.1.1", commit: "a".repeat(40) };
  const agent = { version: "0.1.2", commit: "b".repeat(40) };
  const panel = { version: "0.1.2", commit: "c".repeat(40) };
  const first = { from: { panel: v1, agent: v1 }, panel: v1, agent };
  const second = { from: { panel: v1, agent }, panel, agent };
  const current = {
    ...v1,
    dirty: false,
    channel: "stable",
    agent_version: v1.version,
  };
  const rolled = {
    ...current,
    agent_version: agent.version,
    agent_commit: agent.commit,
  };
  const check = (lock, site, api = {}, file = {}) =>
    checkDeploymentTarget(lockOrigin, lock, async (url, init) => {
      assert.equal(init.redirect, "error");
      assert.equal(url.origin, lockOrigin);
      if (url.pathname === "/release.json") return Response.json(site);
      if (url.pathname === "/downloads/agent/release.json")
        return Response.json({
          channel: "stable",
          version: site.agent_version,
          commit: site.agent_commit ?? site.commit,
          ...file,
        });
      assert.equal(url.pathname, "/api/v1/capabilities");
      return Response.json({
        release: site.version,
        bundled_agent_version: site.agent_version,
        ...api,
      });
    });
  const lockOrigin = "https://panel.example.invalid";
  await check(first, current);
  await check(first, rolled);
  await check(second, rolled);
  await check(second, { ...rolled, ...panel });
  await assert.rejects(check(second, current));
  await assert.rejects(check(first, { ...rolled, ...panel }));
  for (const change of [
    { dirty: true },
    { channel: "preview" },
    { commit: "c".repeat(40) },
    { version: "0.1.2" },
    { agent_version: "0.1.3" },
    { agent_version: "0.1.2" },
    { agent_version: "unknown" },
  ])
    await assert.rejects(check(first, { ...current, ...change }));
  await assert.rejects(check(first, current, { release: "0.1.2" }));
  await assert.rejects(
    check(first, current, { bundled_agent_version: "0.1.2" }),
  );
  await assert.rejects(check(first, rolled, {}, { commit: panel.commit }));
});

test("equal deployment times cannot establish which version serves traffic", async () => {
  const deployments = ["old", "new"].map((version_id) => ({
    created_on: new Date(0).toISOString(),
    versions: [{ version_id, percentage: 100 }],
  }));
  for (const order of [deployments, [...deployments].reverse()]) {
    await assert.rejects(
      servingVersion({ ...env, INSTANCE_NAME: "circle" }, async () =>
        ok({ deployments: order }),
      ),
      /Unknown deployment order/,
    );
  }
});
