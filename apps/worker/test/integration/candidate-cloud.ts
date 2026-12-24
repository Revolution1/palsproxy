import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  apiRelease,
  sourceCreateSchema,
  subscriptionInputSchema,
} from "@palsproxy/contracts";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { initialize, digest } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SourceService } from "../../src/services/sources.ts";
import { SubscriptionService } from "../../src/services/subscriptions.ts";
import { SupabaseIdentity } from "../../src/adapters/supabase-identity.ts";
import app from "../../src/index.ts";
import type { Bindings } from "../../src/types.ts";
import {
  candidateDatabase,
  candidateWorker,
} from "../fixtures/candidate-worker.ts";

const local = process.argv.includes("--local");
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();
const build = JSON.parse(readFileSync("apps/web/dist/release.json", "utf8"));
const lock = JSON.parse(readFileSync("pp.lock.json", "utf8"));
const stable = lock.panel;
const directory = "packages/database/postgres/migrations";
const baseline = git("ls-tree", "-r", stable.commit, directory).split("\n");
const gitTree = git("ls-tree", "-r", "HEAD", directory).split("\n");
assert.ok(
  baseline.length && baseline[0] && baseline.every((s, i) => s === gitTree[i]),
);
const origin = "http://localhost";
const id = () => randomBytes(32).toString("hex");

async function seed(env: Bindings) {
  const email = "owner@example.invalid",
    password = id();
  await initialize(
    instanceStore(env),
    { siteName: "Candidate", ownerName: "Owner", ownerEmail: email },
    "candidate-owner-setup",
  );
  const auth = await AuthService.create(env);
  const token = await auth.bootstrap(email, password, env.SETUP_SECRET!);
  const owner = (await auth.session(token))!;
  const principal = {
    id: owner.id,
    role: "owner" as const,
    kind: "session" as const,
    hash: await digest(token),
    created_at: owner.created_at,
  };
  const source = await new SourceService(env, principal).create(
    sourceCreateSchema.parse({
      name: "Example",
      kind: "manual",
      nodes: ["Tokyo", "Singapore"].map((name, i) => ({
        name,
        protocol: "ss",
        server: "edge.example.invalid",
        port: 443 + i,
        cipher: "aes-128-gcm",
        password: id(),
      })),
    }),
    "candidate-source-create",
  );
  const inputs = [
    { source_id: source.id, required: true, selector: { mode: "all" } },
  ];
  const svc = new SubscriptionService(env, principal);
  const sub = await svc.create(
    subscriptionInputSchema.parse({
      name: "Daily",
      target: "clash-meta",
      inputs,
    }),
    "candidate-subscription-create",
  );
  const link = await svc.link(sub.id);
  return {
    email,
    password,
    inputs,
    path: "/api/v1/subscription-download/" + link.token,
  };
}

function localWorker(env: Bindings, fn: string) {
  const db = env.PG!;
  const rpc = new SupabaseIdentity({
    origin: "https://abcdefghijklmnopqrst.supabase.co",
    key: "sb_secret_synthetic",
    functionName: fn,
    retries: 0,
    fetcher: async (_, init) => {
      const { p_action, p_input, p_request_id } = JSON.parse(
        String(init?.body),
      );
      return db.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE service_role");
        const row = await tx.first(
          `SELECT public."${fn}"($1,$2::jsonb,$3) AS result`,
          [p_action, JSON.stringify(p_input), p_request_id],
        );
        return Response.json(row!.result);
      });
    },
  });
  return async (request: Request) =>
    app.fetch(request, {
      ...env,
      PG: undefined,
      PG_IDENTITY_RPC: rpc,
      POSTGRES_FEATURE_SET: "identity-preview",
      APP_ORIGIN: origin,
      DISTRIBUTION_IP_MODE: "local",
      ASSETS: {
        fetch: async (request: Request) =>
          new Response(
            readFileSync("apps/web/dist" + new URL(request.url).pathname),
            { headers: { "Content-Type": "application/json" } },
          ),
      } as Bindings["ASSETS"],
    });
}

async function verify(t: TestContext, through?: number) {
  if (!local) t.diagnostic("Verifying isolated database before migration");
  if (!local) await candidateDatabase(t);
  const f = await identityDatabase(t, "postgres", { postgresThrough: through });
  const { env, installRpc } = f;
  assert.ok(installRpc);
  env.DATA_ENCRYPTION_KEY = id();
  env.SETUP_SECRET = id();
  env.BUNDLED_AGENT_VERSION = build.agent_version ?? undefined;
  const old = await seed(env);
  if (!local)
    t.diagnostic("Upgrading synthetic subscription and installing RPC");
  await f.upgrade();
  const fn = await installRpc();
  assert.equal((await f.upgrade()).applied, 0);
  assert.equal(await installRpc(), fn);
  if (!local) t.diagnostic("Starting isolated Worker");
  const site = local
    ? { origin, send: localWorker(env, fn) }
    : await candidateWorker(t, env, fn);
  const send = (path: string, init?: RequestInit) =>
    site.send(new Request(site.origin + path, { ...init, redirect: "error" }));
  if (!local) {
    for (let n = 0; n < 30; n++) {
      const ready = await send("/api/v1/system/status")
        .then(async (r) => r.ok && (await r.json()).initialized)
        .catch(() => false);
      if (ready) break;
      if (n === 29) throw Error("Worker or Data API not ready");
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    const release = await (await send("/release.json")).json();
    assert.deepEqual(release, build);
  }
  let cookie = "";
  async function api(path: string, body?: unknown, revision?: number) {
    if (!local) t.diagnostic("Checking " + path);
    const r = await send("/api/v1" + path, {
      method: revision ? "PUT" : body ? "POST" : "GET",
      headers: {
        Origin: site.origin,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...(revision ? { "If-Match": '"' + revision + '"' } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw Error(path + " HTTP " + r.status);
    if (path === "/auth/password/login") {
      cookie = r.headers.get("set-cookie")?.split(";")[0] ?? "";
      assert.ok(cookie);
    }
    return r.json();
  }
  const capabilities = await api("/capabilities");
  assert.equal(capabilities.release, apiRelease);
  assert.equal(capabilities.bundled_agent_version, build.agent_version);
  assert.equal((await api("/openapi.json")).info.version, apiRelease);
  assert.equal((await send("/api/v1/routing-rules")).status, 401);
  await api("/auth/password/login", {
    email: old.email,
    password: old.password,
  });
  const before = await api("/routing-rules");
  const domain = "ticker.example.invalid";
  async function originalLink(hasRule: boolean) {
    if (!local) t.diagnostic("Checking original subscription download");
    const response = await send(old.path);
    assert.equal(response.status, 200);
    const config = await response.text();
    assert.ok(config.includes("edge.example.invalid"));
    assert.equal(config.includes("DOMAIN-SUFFIX," + domain + ","), hasRule);
  }
  await originalLink(false);
  const sets = structuredClone(before.sets);
  sets.binance.domains.push(domain);
  const saved = await api("/admin/routing-rules", { sets }, before.revision);
  const preview = await api("/subscriptions/preview", { inputs: old.inputs });
  assert.equal(preview.state, "preview");
  assert.equal(preview.rules_revision, saved.revision);
  assert.equal(preview.nodes.length, 2);
  await originalLink(true);
  await api("/admin/routing-rules", { rollback: true }, saved.revision);
  await originalLink(false);
}

assert.equal(build.version, apiRelease);
assert.equal(build.commit, git("rev-parse", "HEAD"));
assert.equal(build.dirty, false);
assert.equal(build.channel, "preview");
assert.equal(process.env.PP_RC_TAG, "v" + apiRelease);
assert.equal(
  git("rev-parse", "v" + stable.version + "^{commit}"),
  stable.commit,
);
for (const [name, through] of [
  ["fresh", undefined],
  ["stable " + stable.version, baseline.length],
  ["0.1.12", 113],
] as const) {
  test((local ? "local " : "cloud ") + name, { timeout: 360000 }, async (t) => {
    try {
      await verify(t, through);
    } catch (e) {
      if (local) throw e;
      throw Error(
        "Candidate acceptance failed at " + name + " (details suppressed)",
      );
    }
  });
}
