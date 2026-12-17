import { createTestWorker } from "./miniflare.ts";
import { CertificateIssuer as NativeIssuer } from "../../src/adapters/certificate-issuer.ts";
import {
  CertificateIssuer as TestIssuer,
  type TestIssuerBindings,
} from "./external-issuer.ts";
import { migrationStatements } from "./migration-statements.ts";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import type { TestContext } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { type V4WorkerOptions } from "miniflare";
import type { D1Database } from "@cloudflare/workers-types";

import app from "../../src/index.ts";
import type { Bindings } from "../../src/types.ts";
import { AuthService } from "../../src/services/auth.ts";
export async function circleFixture(
  t: TestContext,
  options: {
    migrationsThrough?: string;
    // Independent current schema needed while exercising an older migration.
    extraMigrations?: string[];
    resourceProfile?: "free" | "paid";
    bundledAgentVersion?: string;
    backgroundRuntime?: boolean;
    databaseBudget?: string;
    siteDNS?: Pick<
      Bindings,
      | "SITE_DNS_ENABLED"
      | "SITE_DNS_INSTANCE_ID"
      | "SITE_DNS_ZONE_ID"
      | "SITE_DNS_ZONE_NAME"
      | "SITE_DNS_TEMPLATE"
      | "SITE_DNS_TOKEN"
    >;
    github?: Pick<Bindings, "GITHUB_CLIENT_ID" | "GITHUB_CLIENT_SECRET">;
    issuer?: Pick<
      TestIssuerBindings,
      Extract<keyof TestIssuerBindings, `CERTIFICATE_${string}`>
    >;
    origin?: string;
    runtime?: boolean;
    scriptExecution?: boolean;
    runtimePort?: number;
    persistPath?: string;
    outboundService?: V4WorkerOptions["outboundService"];
    ipMode?: string;
  } = {},
) {
  {
    // Legacy receipt fixtures are test-only, including environments derived after setup.
    const binding = NativeIssuer.prototype.binding;
    const exchange = (NativeIssuer.prototype as any).exchange;
    t.mock.method(
      NativeIssuer.prototype,
      "binding",
      function (this: NativeIssuer) {
        return (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_MODE ===
          "external-test"
          ? new TestIssuer(this.env, this.fetcher).binding()
          : binding.call(this);
      },
    );
    t.mock.method(
      NativeIssuer.prototype as any,
      "exchange",
      function (this: NativeIssuer, ...args: unknown[]) {
        return (this.env as TestIssuerBindings).CERTIFICATE_ISSUER_MODE ===
          "external-test"
          ? (TestIssuer.prototype as any).exchange.apply(
              new TestIssuer(this.env, this.fetcher),
              args,
            )
          : exchange.apply(this, args);
      },
    );
  }
  const runtime =
    options.runtime ||
    options.backgroundRuntime ||
    options.databaseBudget !== undefined;
  const origin = options.origin ?? "https://palsproxy.example.test";
  const bindings = {
    DATABASE_WRITE_BUDGET_MODE:
      options.databaseBudget !== undefined ? "enforce" : "off",
    ...(options.databaseBudget !== undefined
      ? { DATABASE_LIMITS_JSON: options.databaseBudget }
      : {}),
    ...(options.resourceProfile
      ? { DEPLOYMENT_RESOURCE_PROFILE: options.resourceProfile }
      : {}),
    ...(options.backgroundRuntime
      ? { BACKGROUND_EXECUTION_MODE: "durable" }
      : {}),
    ...options.siteDNS,
    ...options.github,
    ...options.issuer,
    APP_ORIGIN: origin,
    BUNDLED_AGENT_VERSION: options.bundledAgentVersion ?? "",
    SCRIPT_EXECUTION_ENABLED: options.scriptExecution ? "true" : "false",
    DATA_ENCRYPTION_KEY: "ab".repeat(32),
    AUTH_EMAIL_PASSWORD_ENABLED: "true",
    AUTH_GITHUB_ENABLED: "true",
    ...(options.ipMode ? { DISTRIBUTION_IP_MODE: options.ipMode } : {}),
  };
  const bundle = runtime
    ? await build({
        entryPoints: [
          fileURLToPath(
            new URL(
              options.scriptExecution
                ? "../../src/entry.ts"
                : "../../src/index.ts",
              import.meta.url,
            ),
          ),
        ],
        conditions: ["workerd"],
        plugins: [
          ...(options.issuer?.CERTIFICATE_ISSUER_MODE === "external-test"
            ? [
                {
                  name: "test-only-issuer",
                  setup(builder: import("esbuild").PluginBuild) {
                    builder.onResolve(
                      { filter: /(^|\/)certificate-issuer\.ts$/ },
                      (args) => {
                        if (
                          args.importer.endsWith("/fixtures/external-issuer.ts")
                        )
                          return;
                        return {
                          path: fileURLToPath(
                            new URL("./external-issuer.ts", import.meta.url),
                          ),
                        };
                      },
                    );
                  },
                },
              ]
            : []),
          {
            name: "wasm-test-binding",
            setup(build) {
              build.onResolve(
                { filter: /^@jitl\/quickjs-wasmfile-release-sync\/wasm$/ },
                () => ({ path: "./quickjs.wasm", external: true }),
              );
            },
          },
        ],
        bundle: true,
        format: "esm",
        platform: "browser",
        write: false,
      })
    : null;
  const mf = createTestWorker({
    host: "127.0.0.1",
    port: options.runtimePort ?? 0,
    ...(options.scriptExecution
      ? {
          modules: [
            {
              type: "ESModule",
              path: "entry.js",
              contents: bundle!.outputFiles[0].text,
            },
            {
              type: "CompiledWasm",
              path: "quickjs.wasm",
              contents: await readFile(
                fileURLToPath(
                  import.meta
                    .resolve("@jitl/quickjs-wasmfile-release-sync/wasm"),
                ),
              ),
            },
          ],
        }
      : {
          modules: true,
          script:
            bundle?.outputFiles[0].text ??
            'export default {fetch(){return new Response("test")}}',
        }),
    outboundService: options.outboundService,
    bindings,
    compatibilityDate: "2026-08-06",
    durableObjects: {
      ...(options.backgroundRuntime
        ? {
            BACKGROUND_RUNNER: {
              className: "BackgroundTaskRunner",
              useSQLite: true,
            },
          }
        : {}),
      ...(options.databaseBudget !== undefined
        ? { DATABASE_BUDGET: { className: "DatabaseBudget", useSQLite: true } }
        : {}),
    },
    d1Databases: { DB: "circle-test" },
    resourcePersistencePath: options.persistPath,
  });
  t.after(() => mf.dispose());
  const db = (await mf.getD1Database(
    "DB",
  )) as unknown as import("../../src/database/port.ts").Database & D1Database;
  const dir = new URL(
    "../../../../packages/database/migrations/",
    import.meta.url,
  );
  for (const name of (await readdir(dir))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (options.migrationsThrough && name > options.migrationsThrough) break;
    // Match migration-file transaction boundaries and avoid a local HTTP call
    // for every statement. Trigger bodies retain their explicit boundaries.
    const statements = migrationStatements(
      await readFile(new URL(name, dir), "utf8"),
    );
    if (statements.length)
      await db.batch(statements.map((sql) => db.prepare(sql)));
  }
  for (const name of options.extraMigrations ?? []) {
    const statements = migrationStatements(
      await readFile(new URL(name, dir), "utf8"),
    );
    if (statements.length)
      await db.batch(statements.map((sql) => db.prepare(sql)));
  }
  const env: Bindings = { ...bindings, DB: db as unknown as D1Database };
  if (options.backgroundRuntime)
    env.BACKGROUND_RUNNER = (await mf.getDurableObjectNamespace(
      "BACKGROUND_RUNNER",
    )) as unknown as Bindings["BACKGROUND_RUNNER"];
  if (options.databaseBudget !== undefined)
    env.DATABASE_BUDGET = (await mf.getDurableObjectNamespace(
      "DATABASE_BUDGET",
    )) as unknown as Bindings["DATABASE_BUDGET"];
  const auth = await AuthService.create(env),
    ids: Record<string, string> = {},
    cookies: Record<string, string> = {};
  for (const name of ["owner", "admin", "alice", "bob"]) {
    const id = crypto.randomUUID();
    ids[name] = id;
    await db
      .prepare(
        "INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        id,
        name + "@example.invalid",
        name,
        ["owner", "admin"].includes(name) ? name : "member",
        "active",
        new Date().toISOString(),
      )
      .run();
    const raw = await auth.issue(id, "github", 0);
    cookies[name] =
      (origin.startsWith("https:") ? "__Host-" : "") +
      "palsproxy_session=" +
      raw;
  }
  await db
    .prepare(
      "INSERT INTO instance_state(id,site_name,setup_key,setup_request_hash,initialized_at) VALUES(1,'Test','fixture','fixture',?)",
    )
    .bind(new Date().toISOString())
    .run();
  const dispatch = async (
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string },
  ): Promise<Response> =>
    runtime
      ? (mf.dispatchFetch(url, {
          ...init,
          redirect: "manual",
        }) as unknown as Promise<Response>)
      : app.request(url, init, env);
  const request = (
    path: string,
    who = "owner",
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    dispatch(origin + "/api/v1" + path, {
      method,
      headers: {
        "Idempotency-Key": crypto.randomUUID(),
        Origin: origin,
        "Content-Type": "application/json",
        ...(who.startsWith("pp_")
          ? { Authorization: "Bearer " + who }
          : cookies[who]
            ? { Cookie: cookies[who] }
            : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const policy = {
    groups: { existing_ids: [] as string[], allow_create: false },
    members: { existing_ids: [] as string[] },
  };
  const createKey = async (who: string) => {
    const r = await request("/api-keys", who, "POST", {
      name: "Test key",
      expires_in_days: 7,
    });
    if (r.status !== 201)
      throw new Error("key create " + r.status + " " + (await r.text()));
    return r.json() as Promise<{ token: string; key: { id: string } }>;
  };
  return {
    db,
    env,
    auth,
    ids,
    cookies,
    request,
    dispatch,
    createKey,
    policy,
    runtimeURL: runtime ? (await mf.ready).origin : null,
  };
}
