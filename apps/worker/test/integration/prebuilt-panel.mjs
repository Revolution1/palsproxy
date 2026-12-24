// Exercise the extracted Worker itself, including its binary imports. Only the
// transport to the disposable PostgreSQL database substitutes for Supabase.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { Response } from "miniflare";
import { createTestWorker } from "../fixtures/miniflare.ts";
import { postgresDatabase } from "../../src/adapters/postgres-driver.ts";

const dir = process.argv[2],
  file = process.env.PALSPROXY_TEST_POSTGRES_ENV;
const url = parseEnv(readFileSync(file, "utf8")).DATABASE_URL;
assert.equal(new URL(url).hostname, "127.0.0.1");
const db = postgresDatabase({
  url,
  schema: "palsproxy",
  ca: readFileSync(join(dirname(file), "supabase-ca.crt"), "utf8"),
  connectTimeoutMs: 15000,
  statementTimeoutMs: 8000,
  lockTimeoutMs: 3000,
});
const config = JSON.parse(
  readFileSync(join(dir, "wrangler.template.jsonc"), "utf8"),
);
const origin = "https://circle.example.invalid",
  project = "https://abcdefghijklmnopqrst.supabase.co";
const modules = readdirSync(join(dir, "modules"));
const entry = "entry-supabase.js";
assert(
  modules.includes(entry) &&
    modules.some((name) => name.endsWith(".bin")) &&
    modules.some((name) => name.endsWith(".wasm")),
);
const secret = randomBytes(32).toString("hex");
const mf = createTestWorker({
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  modules: [entry, ...modules.filter((name) => name !== entry)].map((path) => ({
    path,
    type:
      path === entry
        ? "ESModule"
        : path.endsWith(".bin")
          ? "Data"
          : "CompiledWasm",
    contents: readFileSync(
      join(dir, "modules", path),
      path === entry ? "utf8" : undefined,
    ),
  })),
  assets: {
    directory: join(dir, config.assets.directory),
    binding: config.assets.binding,
    routerConfig: { has_user_worker: true },
    run_worker_first: config.assets.run_worker_first,
    assetConfig: { not_found_handling: config.assets.not_found_handling },
  },
  durableObjects: Object.fromEntries(
    config.durable_objects.bindings.map((b) => [
      b.name,
      { className: b.class_name, useSQLite: true },
    ]),
  ),
  bindings: {
    ...config.vars,
    APP_ORIGIN: origin,
    SUPABASE_URL: project,
    SUPABASE_SECRET_KEY: "sb_secret_example",
    AUTH_GITHUB_ENABLED: "false",
    AUTH_EMAIL_PASSWORD_ENABLED: "true",
    DISTRIBUTION_IP_MODE: "local",
    SETUP_SECRET: secret,
    DATA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  },
  async outboundService(request) {
    assert.equal(request.url, project + "/rest/v1/rpc/palsproxy_identity_v1");
    assert.equal(request.headers.get("apikey"), "sb_secret_example");
    const { p_action, p_input, p_request_id } = await request.json();
    const row = await db.transaction(async (tx) => {
      await tx.query("SET LOCAL ROLE service_role");
      return tx.first(
        "SELECT public.palsproxy_identity_v1($1,$2::jsonb,$3) AS value",
        [p_action, JSON.stringify(p_input), p_request_id],
      );
    });
    return Response.json(row.value);
  },
});
try {
  const lock = JSON.parse(readFileSync(join(dir, "pp.lock.json"), "utf8"));
  for (const arch of ["amd64", "arm64"]) {
    const name = "palsproxy-agent-linux-" + arch + ".tar.gz";
    const digest = lock.sha256[name];
    for (const path of [name, "sha256/" + digest + "/" + name]) {
      const response = await mf.dispatchFetch(
        origin + "/downloads/agent/" + path,
      );
      assert.equal(response.status, 200);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
    }
  }
  console.log("Verified Agent downloads on both architectures and paths");
  let cookie = "";
  const api = async (path, body) => {
    const r = await mf.dispatchFetch(origin + "/api/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
        ...(cookie ? { cookie } : {}),
        ...(path === "setup" ? { Authorization: "Bearer " + secret } : {}),
      },
      body: JSON.stringify(body),
    });
    const result = await r.json();
    if (!r.ok)
      throw Error(path + " HTTP " + r.status + " " + result?.error?.code);
    if (path === "auth/password/login")
      cookie = r.headers.get("set-cookie")?.split(";")[0];
    return result;
  };
  const email = "owner@example.invalid",
    password = randomUUID();
  await api("setup", {
    siteName: "Package",
    ownerName: "Example",
    ownerEmail: email,
  });
  await api("auth/password/bootstrap", {
    email,
    password,
    setup_secret: secret,
  });
  await api("auth/password/login", { email, password });
  assert(cookie);
  assert.equal((await api("auth/session")).session.member.role, "owner");
  const source = await api("sources", {
    name: "Example",
    kind: "manual",
    nodes: [
      {
        name: "Example",
        protocol: "ss",
        server: "192.0.2.1",
        port: 443,
        cipher: "aes-128-gcm",
        password: randomUUID(),
      },
    ],
  });
  const sub = await api("subscriptions", {
    name: "Example",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  });
  const link = await api("subscriptions/" + sub.id + "/link");
  const download = await mf.dispatchFetch(origin + new URL(link.url).pathname);
  assert.equal(download.status, 200);
  assert((await download.text()).includes("192.0.2.1"));
  console.log("Verified packaged workerd login, subscription and download");
} finally {
  await mf.dispose();
  await db.dispose();
}
