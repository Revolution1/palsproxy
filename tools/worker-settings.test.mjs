import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inheritWorker } from "./worker-settings.mjs";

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
        db,
        origin,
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
  assert.equal(config.d1_databases[0].database_id, id);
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
      : ok({ bindings: [db, origin] }),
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

test("stop on denied reads, missing or conflicting bindings and non-D1 instances", async () => {
  await assert.rejects(
    inheritWorker(
      template(),
      env,
      async () => new Response(null, { status: 403 }),
    ),
    /403/,
  );
  await assert.rejects(
    inheritWorker(
      template(),
      { ...env, INSTANCE_D1_ID: "wrong" },
      bindings(db, origin),
    ),
    /conflicts/,
  );
  for (const list of [
    [db],
    [origin],
    [db, db, origin],
    [{ ...db, type: "kv_namespace" }, origin],
    [
      db,
      origin,
      { name: "DATABASE_PROVIDER", type: "plain_text", text: "supabase" },
    ],
  ])
    await assert.rejects(inheritWorker(template(), env, bindings(...list)));
});

test("empty Worker needs explicit install values", async () => {
  const config = template();
  await assert.rejects(
    inheritWorker(template(), env, bindings()),
    /INSTANCE_D1_ID/,
  );
  await inheritWorker(
    config,
    { ...env, INSTANCE_D1_ID: id, INSTANCE_ORIGIN: origin.text },
    bindings(),
  );
  assert.equal(config.d1_databases[0].database_id, id);
  assert.equal(config.vars.SCRIPT_EXECUTION_ENABLED, "false");
});

test("production Supabase redeploy keeps the RPC entry without attaching D1", async () => {
  const config = template();
  const args = [
    origin,
    { name: "SUPABASE_SECRET_KEY", type: "secret_text" },
    ...Object.entries({
      DATABASE_PROVIDER: "postgres",
      DATABASE_WRITE_BUDGET_MODE: "off",
      POSTGRES_FEATURE_SET: "identity-preview",
      SUPABASE_URL: "https://example.supabase.co",
    }).map(([name, text]) => ({ name, text, type: "plain_text" })),
  ];
  await inheritWorker(config, env, bindings(...args));
  assert.equal(config.main, "apps/worker/src/entry-supabase.ts");
  assert.equal(config.d1_databases, undefined);
  assert.equal(config.vars.SUPABASE_SECRET_KEY, undefined);
  await assert.rejects(
    inheritWorker(template(), env, bindings(...args, db)),
    /Invalid Supabase/,
  );
});
