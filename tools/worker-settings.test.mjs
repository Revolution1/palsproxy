import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { configureProject, inheritWorker } from "./worker-settings.mjs";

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
  { name: "SUPABASE_SECRET_KEY", type: "secret_text" },
  { name: "DATABASE_PROVIDER", type: "plain_text", text: "postgres" },
  {
    name: "SUPABASE_URL",
    type: "plain_text",
    text: "https://circle.supabase.co",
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
  config.vars.SUPABASE_URL = "https://circle.supabase.co";
  configureProject(config, {});
  for (const url of [
    "https://circle.supabase.co.evil.com",
    "https://user@circle.supabase.co",
    "http://circle.supabase.co",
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
      INSTANCE_SUPABASE_URL: "https://circle.supabase.co",
    },
    bindings(),
  );
  assert.equal(config.vars.APP_ORIGIN, origin.text);
  assert.equal(config.vars.SUPABASE_URL, "https://circle.supabase.co");
});
