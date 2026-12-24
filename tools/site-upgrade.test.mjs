import test from "node:test";
import {
  availableUpdate,
  startUpstreamBuild,
  publishedPanel,
} from "../apps/worker/src/services/available-update.ts";
import { createHash } from "node:crypto";
import { approved } from "../apps/worker/src/updater/package.ts";
import { checkInstall } from "./site-install.mjs";
import assert from "node:assert/strict";
import {
  apiRelease,
  releasePolicySchema,
  siteUpgradeSchema,
  buildEventSchema,
  recommendationsSchema,
  upgradePlanSchema,
  recommendationsURL,
  workerUpdateURL,
} from "../packages/contracts/src/index.ts";
import {
  savePatchPolicy,
  saveReleasePolicy,
  permitsRelease,
  siteUpgrade,
  reportBuild,
} from "../apps/worker/src/services/site-upgrade.ts";
import {
  handleUpgrade,
  patchAlarm,
  expire,
  advance,
} from "../apps/worker/src/adapters/site-upgrade.ts";
import { serving, review, failureReason } from "./site-upgrade.mjs";
import { databaseTarget, prepareDatabase } from "./site-database.mjs";
import { agentFiles } from "./release.mts";
import { describeDeployment } from "./recommendations.mjs";

const component = (version, c) => ({ version, commit: c.repeat(40) });
const pair = {
  panel: component(apiRelease, "a"),
  agent: component("0.1.4", "b"),
};
const old = { ...pair, panel: component("0.0.1", "c") };
const start = {
  ...pair,
  from: old,
  deployment_commit: "d".repeat(40),
  deployment_sha256: "1".repeat(64),
  verified_from: [],
};
const bytes = JSON.stringify({
  schema: 1,
  from: pair,
  panel: component("99.0.0", "f"),
  agent: pair.agent,
  sha256: Object.fromEntries(agentFiles.map((name) => [name, "2".repeat(64)])),
});
const target = {
  ...describeDeployment({ commit: "e".repeat(40), bytes }),
  site_upgrade_from: [pair],
};
const catalog = {
  schema: 1,
  recommended: target.deployment_commit,
  deployments: [target, start],
};
const tool_commit = "0".repeat(40),
  worker_version = crypto.randomUUID(),
  build = crypto.randomUUID();
const agent = { ...pair.agent, channel: "stable" };
const panel = {
  ...pair.panel,
  channel: "stable",
  dirty: false,
  agent_version: agent.version,
  agent_commit: agent.commit,
  deployment_commit: tool_commit,
  deployment_sha256: start.deployment_sha256,
};
const plan = upgradePlanSchema.parse({
  source: {
    ...pair,
    tool_commit,
    worker_version,
    deployment_sha256: start.deployment_sha256,
  },
  previous: null,
  target: {
    panel: target.panel,
    agent: target.agent,
    deployment_commit: target.deployment_commit,
    deployment_sha256: target.deployment_sha256,
  },
});
function fixture(t, upstream = catalog, gate = null) {
  const slots = new Map();
  let alarm,
    hooks = 0,
    revoked = false;
  const storage = {
    get: async (k) => structuredClone(slots.get(k)),
    put: async (k, v) => slots.set(k, structuredClone(v)),
    setAlarm: async (value) => {
      alarm = value;
    },
    deleteAlarm: async () => {
      alarm = undefined;
    },
    transaction: (fn) => fn(storage),
  };
  const env = {
    APP_ORIGIN: "https://example.invalid",
    SITE_UPGRADE_HOOK:
      "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/synthetic",
    SITE_UPGRADE_TOKEN: "9".repeat(64),
    DATABASE_PROVIDER: "postgres",
    BUNDLED_AGENT_VERSION: agent.version,
    PP_VERSION: { id: worker_version },
    PG_IDENTITY_RPC: {
      call: async (action) =>
        action === "site_upgrade_owner"
          ? !revoked
          : action === "key_lookup"
            ? {
                data: revoked
                  ? null
                  : {
                      member_id: "one",
                      id: "key",
                      role: "owner",
                      created_at: 1,
                    },
              }
            : { revision: 1, active_rules: null, previous_rules: null },
    },
    ASSETS: {
      fetch: async (r) =>
        Response.json(r.url.includes("/agent/") ? agent : panel),
    },
    BACKGROUND_RUNNER: {
      idFromName: (v) => v,
      get: () => ({
        fetch: (url, init) =>
          handleUpgrade(storage, env, new Request(url, init)),
      }),
    },
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === recommendationsURL) return Response.json(upstream);
    if (url === workerUpdateURL) return Response.json(gate);
    assert.equal(url, env.SITE_UPGRADE_HOOK);
    hooks++;
    return Response.json({ success: true, result: { build_uuid: build } });
  });
  const owner = { role: "owner", kind: "key", id: "one", hash: "test-hash" };
  return {
    env,
    owner,
    storage,
    get hooks() {
      return hooks;
    },
    get alarm() {
      return alarm;
    },
    set revoked(v) {
      revoked = v;
    },
  };
}
test("release discovery respects the channel and promotes the same RC series without using Latest", () => {
  const release = (tag_name, prerelease = false) => ({
    tag_name,
    prerelease,
    draft: false,
  });
  const rows = [
    release("agent-v9.0.0"),
    release("v1.2.4-rc.10", true),
    release("v1.2.4-rc.9", true),
    release("v1.2.3"),
    release("v1.2.3-rc.3", true),
    release("v1.2.5-preview.1", true),
    release("v2.0.0", true),
    release("v2.0.1-rc.1"),
    { ...release("v3.0.0"), draft: true },
  ];
  assert.equal(publishedPanel(rows, "1.2.3-rc.3", "stable"), "1.2.3");
  assert.equal(publishedPanel(rows, "1.2.3", "stable"), null);
  assert.equal(publishedPanel(rows, "1.2.3", "preview"), "1.2.4-rc.10");
  assert.equal(publishedPanel(rows, "1.2.4", "preview"), null);
  assert.throws(() => publishedPanel({}, "1.2.3", "stable"));
});

test("owner discovery uses verified paths for self-hosted sites and never triggers a hook", async (t) => {
  const f = fixture(t);
  await assert.rejects(availableUpdate(f.env, { ...f.owner, role: "admin" }), {
    status: 403,
  });
  const update = await availableUpdate(f.env, f.owner);
  assert.equal(update.source, "recommended");
  assert.equal(update.status, "upgrade");
  assert.equal(update.target.panel.version, target.panel.version);
  delete f.env.SITE_UPGRADE_HOOK;
  f.env.PP_UPSTREAM_CHANNEL = "stable";
  globalThis.fetch.mock.mockImplementation(async (url, init) => {
    assert.equal(
      new URL(url).pathname,
      "/repos/Revolution1/palsproxy/releases",
    );
    assert.equal(new Headers(init.headers).has("authorization"), false);
    return Response.json([
      { tag_name: "v999.0.0", draft: false, prerelease: false },
    ]);
  });
  assert.deepEqual(await availableUpdate(f.env, f.owner), {
    source: "upstream",
    current: apiRelease,
    channel: "stable",
    version: "999.0.0",
  });
  globalThis.fetch.mock.mockImplementation(
    async () => new Response(null, { status: 429 }),
  );
  assert.deepEqual(await availableUpdate(f.env, f.owner), {
    source: "unavailable",
  });
  assert.equal(f.hooks, 0);
});

test("stable discovery skips pages of RCs and fails closed on incomplete release history", async (t) => {
  const { env, owner } = fixture(t);
  delete env.SITE_UPGRADE_HOOK;
  env.PP_UPSTREAM_CHANNEL = "stable";
  let fail = false;
  globalThis.fetch.mock.mockImplementation(async (url) => {
    const { hostname, searchParams } = new URL(url);
    assert.equal(hostname, "api.github.com");
    const page = Number(searchParams.get("page"));
    if (page === 1)
      return Response.json(
        Array.from({ length: 30 }, (_, i) => ({
          tag_name: "v999.1.0-rc." + (i + 1),
          prerelease: true,
          draft: false,
        })),
        { headers: { Link: '<https://example.invalid/>; rel="next"' } },
      );
    assert.equal(page, 2);
    if (fail) return new Response(null, { status: 429 });
    return Response.json([
      { tag_name: "v999.0.0", draft: false, prerelease: false },
    ]);
  });
  assert.equal((await availableUpdate(env, owner)).version, "999.0.0");
  fail = true;
  assert.deepEqual(await availableUpdate(env, owner), {
    source: "unavailable",
  });
});

test("failed GitHub verification never consumes approval or dispatches a hook", async (t) => {
  const { env, owner } = fixture(t);
  env.PP_UPSTREAM_CHANNEL = "preview";
  env.PP_UPSTREAM_DEPLOY_HOOK = env.SITE_UPGRADE_HOOK;
  delete env.SITE_UPGRADE_HOOK;
  const policy = await saveReleasePolicy(env, owner, {
    mode: "manual",
    channel: "preview",
    approved: null,
    revision: null,
  });
  const input = {
    version: "999.0.0-rc.1",
    deployment: "d".repeat(40),
    revision: policy.revision,
  };
  const calls = [];
  let reply;
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    calls.push([
      new URL(url).hostname,
      options.redirect,
      options.cache,
      new Headers(options.headers).has("authorization"),
    ]);
    return reply;
  });
  for (const [status, headers, code, delay] of [
    [403, {}, "release_check_denied"],
    [401, {}, "release_check_denied"],
    [403, { "x-ratelimit-remaining": "0" }, "release_check_rate_limited", 60],
    [403, { "retry-after": "42" }, "release_check_rate_limited", 42],
    [429, { "retry-after": "123" }, "release_check_rate_limited", 123],
    [503, {}, "release_check_unavailable"],
    [302, { location: "https://example.invalid" }, "release_check_unavailable"],
    [200, {}, "release_check_unavailable"],
  ]) {
    reply = new Response("private-body", { status, headers });
    await assert.rejects(startUpstreamBuild(env, owner, input), (err) => {
      assert.equal(err.code, code);
      assert.equal(err.status, delay ? 429 : 503);
      assert.equal(err.retryAfter, delay);
      assert.ok(!err.message.includes("private-body"));
      return true;
    });
    assert.deepEqual(calls.splice(0), [
      ["api.github.com", "manual", "no-store", false],
    ]);
    const { upstream } = await siteUpgrade(env, owner);
    assert.deepEqual(upstream.policy, policy);
    assert.equal(upstream.build, undefined);
  }
});

test("manual upstream build is reserved once and bound to its production revision, owner and hook response", async (t) => {
  const f = fixture(t);
  const { env, owner } = f;
  const deployment = "d".repeat(40),
    version = "999.1.2",
    tag = "e".repeat(40);
  const hook = env.SITE_UPGRADE_HOOK;
  delete env.SITE_UPGRADE_HOOK;
  env.PP_UPSTREAM_CHANNEL = "stable";
  env.PP_UPSTREAM_DEPLOY_HOOK = hook;
  env.GITHUB_CLIENT_ID = "synthetic";
  env.GITHUB_CLIENT_SECRET = "example";
  const auth = "Basic " + btoa("synthetic:example");
  const seen = new Set();
  let triggers = 0,
    ready = false,
    fail = false;
  const remote = globalThis.fetch.mock;
  remote.mockImplementation(async (url, options) => {
    const headers = new Headers(options.headers);
    const signed =
      new URL(url).hostname === "api.github.com" &&
      options.cache === "no-store";
    assert.equal(headers.get("authorization"), signed ? auth : null);
    if (signed) {
      assert.equal(options.cf, undefined);
      assert.equal(options.redirect, "manual");
      seen.add(new URL(url).pathname.split("/").pop());
    }
    if (url === hook) {
      triggers++;
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "manual");
      if (fail) throw Error("uncertain");
      return Response.json({
        success: true,
        result: { build_uuid: build, already_exists: true },
      });
    }
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/releases") && searchParams.get("page") === "1")
      return Response.json(
        [{ tag_name: "agent-v999.0.0", draft: false, prerelease: false }],
        { headers: { Link: '<https://example.invalid/>; rel="next"' } },
      );
    if (pathname.endsWith("/releases") && searchParams.get("page") === "2")
      return Response.json([
        { tag_name: "v" + version, draft: false, prerelease: false },
      ]);
    if (pathname.endsWith("/commits"))
      return Response.json([
        { sha: searchParams.get("sha") === "production" ? deployment : tag },
      ]);
    if (pathname.endsWith("/package.json")) return Response.json({ version });
    assert.ok(pathname.endsWith("/" + deployment + "/pp.lock.json"));
    return Response.json({
      panel: { version: ready ? version : apiRelease, commit: tag },
    });
  });
  const { revision } = await saveReleasePolicy(env, owner, {
    mode: "manual",
    channel: "stable",
    approved: null,
    revision: null,
  });
  const input = { version, deployment, revision };
  const trigger = () => startUpstreamBuild(env, owner, input);
  const permit = () => permitsRelease(env, version, build, deployment);
  assert.equal((await availableUpdate(env, owner)).deployment, null);
  await assert.rejects(trigger(), { status: 409 });
  await assert.rejects(
    startUpstreamBuild(env, { ...owner, role: "admin" }, input),
    { status: 403 },
  );
  ready = true;
  assert.equal((await availableUpdate(env, owner)).deployment, deployment);
  await assert.rejects(
    startUpstreamBuild(env, owner, { ...input, deployment: tag }),
    { status: 409 },
  );
  assert.equal(triggers, 0);
  const started = siteUpgradeSchema.parse(await trigger()).upstream;
  assert.deepEqual(seen, new Set(["releases", "commits"]));
  assert.equal(started.build.state, "running");
  assert.equal(started.policy.approved, null);
  assert.ok(!JSON.stringify(started).includes(hook));
  await assert.rejects(trigger(), { status: 409 });
  await assert.rejects(
    startUpstreamBuild(env, owner, {
      ...input,
      revision: started.policy.revision,
    }),
    { status: 409 },
  );
  assert.equal(triggers, 1);
  assert.equal(await permit(), true);
  assert.equal(
    await permitsRelease(env, version, crypto.randomUUID(), deployment),
    false,
  );
  assert.equal(await permitsRelease(env, version, build, tag), false);
  assert.equal(await permitsRelease(env, version), false);
  f.revoked = true;
  assert.equal(await permit(), false);
  f.revoked = false;
  const saved = await saveReleasePolicy(env, owner, started.policy);
  assert.equal(await permit(), false);
  fail = true;
  const failed = (
    await startUpstreamBuild(env, owner, { ...input, revision: saved.revision })
  ).upstream;
  assert.equal(failed.build.state, "failed");
  assert.equal(await permit(), false);
  fail = false;
  const retry = (
    await startUpstreamBuild(env, owner, {
      ...input,
      revision: failed.policy.revision,
    })
  ).upstream;
  assert.equal(retry.build.state, "running");
  t.mock.method(Date, "now", () => retry.build.started_at + 1800001);
  assert.equal(await permit(), false);
  assert.equal((await siteUpgrade(env, owner)).upstream.build.state, "expired");
});

test("upstream builds read the owner's channel and exact manual approval independently of stable patch schedules", async (t) => {
  const { env, owner } = fixture(t);
  const off = {
    channel: "stable",
    mode: "automatic",
    approved: null,
    revision: null,
  };
  await assert.rejects(saveReleasePolicy(env, owner, off), { status: 409 });
  delete env.SITE_UPGRADE_HOOK;
  env.PP_UPSTREAM_CHANNEL = "preview";
  const rc = "999.1.0-rc.2",
    stable = "999.1.0";
  const check = (version) => permitsRelease(env, version);
  const current = async () =>
    siteUpgradeSchema.parse(await siteUpgrade(env, owner)).upstream;
  assert.equal((await current()).version, apiRelease);
  assert.equal((await current()).policy.channel, "preview");
  assert.equal(await check(rc), true);
  assert.equal(await check(stable), true);
  assert.equal(await check(apiRelease), false);
  assert.equal(await check("0.0.1"), false);
  await assert.rejects(
    saveReleasePolicy(env, { ...owner, role: "admin" }, off),
    { status: 403 },
  );
  const saved = await saveReleasePolicy(env, owner, off);
  await assert.rejects(saveReleasePolicy(env, owner, off), { status: 409 });
  assert.equal(await check(rc), false);
  assert.equal(await check(stable), true);
  assert.deepEqual((await current()).policy, saved);
  assert.equal(
    releasePolicySchema.safeParse({ ...saved, mode: "manual", approved: rc })
      .success,
    false,
  );
  const manual = await saveReleasePolicy(env, owner, {
    ...saved,
    mode: "manual",
    channel: "preview",
    approved: rc,
  });
  assert.equal(await check(rc), true);
  assert.equal(await check("999.1.0-rc.3"), false);
  assert.equal(await check(stable), false);
  await saveReleasePolicy(env, owner, { ...manual, approved: null });
  assert.equal(await check(rc), false);
});
test("daily approval never authorizes maintenance, another owner or a disabled window", async (t) => {
  const next = apiRelease.replace(/\d+$/, (n) => String(Number(n) + 1));
  const patch = { ...target, panel: component(next, "f") };
  const data = { ...catalog, deployments: [patch, start] };
  const f = fixture(t, data),
    { env, owner, storage } = f;
  const disabled = { hour_utc: null, revision: null };
  assert.deepEqual((await siteUpgrade(env, owner)).patch_policy, disabled);
  await assert.rejects(
    savePatchPolicy(env, { ...owner, role: "admin" }, disabled),
    { status: 403 },
  );
  const now = Date.UTC(2026, 0, 1, 7, 1);
  t.mock.method(Date, "now", () => now);
  let saved = await savePatchPolicy(env, owner, { ...disabled, hour_utc: 8 });
  assert.equal(f.alarm, Date.UTC(2026, 0, 1, 8));
  await assert.rejects(savePatchPolicy(env, owner, disabled), { status: 409 });
  await patchAlarm(storage, env);
  assert.equal(f.hooks, 0);
  saved = await savePatchPolicy(env, owner, { ...saved, hour_utc: 7 });
  await patchAlarm(storage, env);
  assert.equal(f.hooks, 0);
  assert.equal(
    recommendationsSchema.safeParse({
      ...catalog,
      deployments: [{ ...target, automatic_patch_from: [pair] }, start],
    }).success,
    false,
  );
  patch.automatic_patch_from = [pair];
  f.revoked = true;
  await patchAlarm(storage, env);
  assert.equal(f.hooks, 0);
  f.revoked = false;
  await patchAlarm(storage, env);
  await patchAlarm(storage, env);
  assert.equal(f.hooks, 1);
  const { receipt } = await siteUpgrade(env, owner);
  assert.equal(receipt.automatic, true);
  const event = (action) =>
    reportBuild(env, "Bearer " + env.SITE_UPGRADE_TOKEN, {
      action,
      id: receipt.id,
      build,
      tool_commit,
      worker_version,
    });
  await event("claim");
  await assert.rejects(event("backup"), { status: 409 });
  await event("checking");
  await savePatchPolicy(env, owner, { ...saved, hour_utc: null });
  await assert.rejects(event("switching"), { status: 409 });
  assert.equal(f.alarm, undefined);
});
test("a browser install needs the exact reviewed manifest and SQL", () => {
  const sql = "SELECT 1;";
  const accepted = {
    ...catalog,
    deployments: [
      {
        ...target,
        browser_install_sha256: createHash("sha256").update(sql).digest("hex"),
      },
      start,
    ],
  };
  assert.throws(() => checkInstall(catalog, catalog.recommended, bytes, sql));
  assert.throws(() =>
    checkInstall(accepted, catalog.recommended, bytes, sql + " "),
  );
  assert.throws(() =>
    checkInstall(accepted, catalog.recommended, bytes + " ", sql),
  );
  checkInstall(accepted, catalog.recommended, bytes, sql);
  assert.throws(() => review(catalog, plan, bytes, true));
});
test("upgrade failures preserve actionable codes without forwarding raw errors", async (t) => {
  const { env, owner } = fixture(t);
  const { receipt } = await siteUpgrade(env, owner, plan);
  const send = (action, reason) =>
    reportBuild(
      env,
      "Bearer " + env.SITE_UPGRADE_TOKEN,
      buildEventSchema.parse({
        action,
        reason,
        build,
        tool_commit,
        worker_version,
        id: receipt.id,
      }),
    );
  await send("claim");
  const origin = "https://abcdefghijklmnopqrst.supabase.co";
  await assert.rejects(
    prepareDatabase({
      origin,
      secrets: {
        SITE_DATABASE_URL:
          "postgresql://test:test@db.abcdefghijklmnopqrst.supabase.co/postgres",
      },
    }),
    (error) => failureReason(error, "preparing") === "database_ca",
  );
  assert.equal(
    failureReason(new Error("raw provider text"), "backup"),
    "backup",
  );
  assert.throws(() => send("failed", "raw provider text"));
  await send("failed", "database_ca");
  assert.equal((await siteUpgrade(env, owner)).receipt.reason, "database_ca");
});
test("one owner approval pins a build, rejects a stale claim and survives a lost cutover receipt", async (t) => {
  const f = fixture(t),
    { env, owner } = f;
  await assert.rejects(siteUpgrade(env, { ...owner, role: "admin" }), {
    status: 403,
  });
  const preview = await siteUpgrade(env, owner);
  assert.deepEqual(preview.plan, plan);
  assert.equal(
    upgradePlanSchema.safeParse({ ...plan, sql: "example" }).success,
    false,
  );
  await assert.rejects(
    siteUpgrade(env, owner, {
      ...plan,
      source: { ...plan.source, worker_version: crypto.randomUUID() },
    }),
    { status: 409 },
  );
  const started = await siteUpgrade(env, owner, plan);
  assert.ok(!JSON.stringify(started).includes(owner.hash));
  await assert.rejects(siteUpgrade(env, owner, plan), { status: 409 });
  assert.equal(f.hooks, 1);
  const { id } = started.receipt;
  const event = (action, fields = {}) =>
    reportBuild(env, "Bearer " + env.SITE_UPGRADE_TOKEN, {
      id,
      build,
      tool_commit,
      action,
      worker_version,
      ...fields,
    });
  await assert.rejects(reportBuild(env, "Bearer wrong", { action: "claim" }), {
    status: 403,
  });
  await assert.rejects(event("claim", { build: crypto.randomUUID() }), {
    status: 409,
  });
  await assert.rejects(event("claim", { tool_commit: "f".repeat(40) }), {
    status: 409,
  });
  await event("claim");
  await assert.rejects(event("claim"), { status: 409 });
  await assert.rejects(event("switching"), { status: 409 });
  await event("backup");
  await assert.rejects(event("migrating"), { status: 409 });
  await event("migrating", { backup_sha256: "7".repeat(64) });
  await event("rpc");
  await event("checking");
  f.revoked = true;
  await assert.rejects(event("switching"), { status: 409 });
  f.revoked = false;
  await event("switching");
  await event("unknown", { reason: "cutover" });
  const pending = await siteUpgrade(env, owner);
  assert.equal(pending.status, "busy");
  assert.equal(pending.receipt.reason, "cutover");
  assert.equal(pending.receipt.database, "verified");
  await assert.rejects(event("claim"), { status: 409 });
  const recovery = { build: crypto.randomUUID() };
  await event("inspect", recovery);
  await event("failed", recovery);
  assert.equal((await siteUpgrade(env, owner)).plan.previous, id);
  await assert.rejects(siteUpgrade(env, owner, plan), { status: 409 });
  assert.equal(expire(started.receipt, Infinity).state, "failed");
  assert.equal(
    expire({ ...started.receipt, step: "checking" }, Infinity).state,
    "unknown",
  );
});
test("Agent-only release skips migrations and requires a final verification", () => {
  const agentPlan = {
    ...plan,
    target: {
      ...plan.target,
      panel: pair.panel,
      agent: component("1.0.0", "9"),
    },
  };
  let receipt = {
    plan: agentPlan,
    state: "running",
    step: "preparing",
    database: "unchecked",
  };
  const next = (action) => advance(receipt, { action }, Date.now());
  assert.equal(next("backup"), null);
  receipt = next("checking");
  assert.equal(receipt.database, "skipped");
  receipt = next("switching");
  assert.equal(next("succeeded"), null);
  receipt = next("verifying");
  receipt = next("succeeded");
  assert.equal(receipt.state, "succeeded");
  assert.equal(next("failed"), null);
});
test("build checks approval, live digest, exact traffic and project", async () => {
  assert.equal(review(catalog, plan, bytes).panel.commit, target.panel.commit);
  assert.throws(() =>
    review(
      {
        ...catalog,
        deployments: [{ ...target, site_upgrade_from: undefined }, start],
      },
      plan,
      bytes,
    ),
  );
  assert.throws(() =>
    review(
      {
        ...catalog,
        deployments: [{ ...target, withdrawn: { en: "test" } }, start],
      },
      plan,
      bytes,
    ),
  );
  const env = {
    INSTANCE_NAME: "test",
    INSTANCE_ORIGIN: "https://example.invalid",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "synthetic",
  };
  const latest = { ...panel };
  const version = { percentage: 100, version_id: worker_version };
  const request = async (url) =>
    Response.json(
      {
        "/release.json": latest,
        "/api/v1/capabilities": {
          release: latest.version,
          bundled_agent_version: agent.version,
        },
        "/downloads/agent/release.json": agent,
        "/api/v1/system/status": { initialized: true },
      }[new URL(url).pathname] ?? {
        success: true,
        result: {
          deployments: [
            { created_on: new Date().toISOString(), versions: [version] },
          ],
        },
      },
    );
  assert.equal((await serving(env, plan, request)).side, "source");
  version.percentage = 50;
  await assert.rejects(serving(env, plan, request));
  version.percentage = 100;
  version.version_id = crypto.randomUUID();
  Object.assign(latest, target.panel);
  await assert.rejects(serving(env, plan, request));
  latest.deployment_sha256 = target.deployment_sha256;
  assert.equal((await serving(env, plan, request)).side, "target");
  assert.throws(() =>
    databaseTarget(
      "https://abcdefghijklmnopqrst.supabase.co",
      "postgresql://test:test@db.example.invalid/postgres",
    ),
  );
});

test("private updater binds the approved digest and rechecks the owner before cutover", async (t) => {
  const gate = {
    source: start.deployment_sha256,
    target: target.deployment_sha256,
    sha256: "6".repeat(64),
  };
  const f = fixture(
    t,
    {
      ...catalog,
      deployments: [target, { ...start, deployment_commit: tool_commit }],
    },
    gate,
  );
  const { env, owner } = f;
  let job;
  delete env.SITE_UPGRADE_HOOK;
  env.SITE_UPDATER = {
    fetch: async (req) => {
      job = await req.json();
      return new Response(null, { status: 202 });
    },
  };
  const preview = await siteUpgrade(env, owner);
  assert.equal(preview.patch_policy.hour_utc, null);
  assert.equal(preview.plan.worker_sha256, gate.sha256);
  assert.equal(preview.patch_eligible, false);
  await approved(preview.plan, false);
  await assert.rejects(approved(preview.plan, true), /Unapproved/);
  gate.sha256 = "7".repeat(64);
  await assert.rejects(siteUpgrade(env, owner, preview.plan), { status: 409 });
  gate.sha256 = preview.plan.worker_sha256;
  const { receipt } = await siteUpgrade(env, owner, preview.plan);
  assert.deepEqual(job, { id: receipt.id, plan: preview.plan });
  const send = (action, build = receipt.id) =>
    reportBuild(env, "Bearer " + env.SITE_UPGRADE_TOKEN, {
      action,
      id: receipt.id,
      build,
      tool_commit,
      worker_version,
    });
  await assert.rejects(send("claim", crypto.randomUUID()), { status: 409 });
  await send("claim");
  await assert.rejects(send("backup"), { status: 409 });
  await send("checking");
  f.revoked = true;
  await assert.rejects(send("switching"), { status: 409 });
  await send("failed");
  assert.equal((await siteUpgrade(env, owner)).receipt.state, "failed");
});

test("private scheduled patches require both approvals and an active owner window", async (t) => {
  const patch = {
    ...target,
    panel: component(
      apiRelease.replace(/\d+$/, (n) => String(Number(n) + 1)),
      "f",
    ),
  };
  const gate = {
    source: start.deployment_sha256,
    target: patch.deployment_sha256,
    sha256: "6".repeat(64),
  };
  const f = fixture(
    t,
    {
      ...catalog,
      deployments: [patch, { ...start, deployment_commit: tool_commit }],
    },
    gate,
  );
  const { env, storage, owner } = f;
  delete env.SITE_UPGRADE_HOOK;
  const jobs = [];
  env.SITE_UPDATER = {
    fetch: async (req) => {
      jobs.push(await req.json());
      return new Response(null, { status: 202 });
    },
  };
  t.mock.method(Date, "now", () => Date.UTC(2026, 0, 1, 7, 5));
  const policy = await savePatchPolicy(env, owner, {
    revision: null,
    hour_utc: 7,
  });
  await patchAlarm(storage, env);
  patch.automatic_patch_from = [pair];
  gate.source = "7".repeat(64);
  await patchAlarm(storage, env);
  gate.source = start.deployment_sha256;
  f.revoked = true;
  await patchAlarm(storage, env);
  assert.equal(jobs.length, 0);
  f.revoked = false;
  await patchAlarm(storage, env);
  await patchAlarm(storage, env);
  assert.equal(jobs.length, 1);
  assert.equal(f.hooks, 0);
  const [{ id, plan }] = jobs;
  const send = (action) =>
    reportBuild(env, "Bearer " + env.SITE_UPGRADE_TOKEN, {
      action,
      id,
      build: id,
      tool_commit,
      worker_version,
    });
  assert.equal((await send("claim")).receipt.automatic, true);
  await approved(plan, true);
  await send("checking");
  delete patch.automatic_patch_from;
  await assert.rejects(approved(plan, true), /Unapproved/);
  await savePatchPolicy(env, owner, { ...policy, hour_utc: null });
  await assert.rejects(send("switching"), { status: 409 });
});
