import { readFile, writeFile, unlink, open } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import Cloudflare from "cloudflare";
/** Isolated cloud test fixture; no product route, database password or Hyperdrive binding. */
export async function rpcWorker(input: {
  origin: string;
  rpc: string;
  apiKey: string;
  folder: string;
  application?: {
    entry: string;
    vars: Record<string, string>;
    setupSecret: string;
    dataEncryptionKey?: string;
    backgroundCrons?: string[];
    nodeSecrets?: { dnsToken: string; accountJWK: string };
  };
}) {
  if (
    !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(input.origin) ||
    !/^palsproxy_(?:rpc_test_[a-f0-9]{16}|identity_test_[a-f0-9]{16}_v1)$/.test(
      input.rpc,
    )
  )
    throw Error("Test target ownership invalid");
  const require = createRequire(import.meta.url),
    undici = require(
      require.resolve("undici", {
        paths: [dirname(require.resolve("miniflare"))],
      }),
    ),
    proxy = new undici.ProxyAgent("http://127.0.0.1:10808");
  const readCredentials = () =>
    JSON.parse(
      execFileSync(
        "python3",
        [
          "-c",
          "from pathlib import Path;import tomllib,json;print(json.dumps({'token':tomllib.loads((Path.home()/'Library/Preferences/.wrangler/config/default.toml').read_text())['oauth_token']}))",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ),
    );
  const credentials = readCredentials();
  const account = JSON.parse(
    await readFile("work/deploy/cloudflare-resources.json", "utf8"),
  ).account_id;
  const cf = new Cloudflare({
    apiToken: credentials.token,
    maxRetries: 0,
    timeout: 20000,
    fetch: (url, init) => undici.fetch(url, { ...init, dispatcher: proxy }),
  });
  const refreshCredentials = () => {
    // Let the official CLI refresh its OAuth session; never implement token refresh here.
    execFileSync("pnpm", ["exec", "wrangler", "whoami"], {
      timeout: 30000,
      env: {
        ...process.env,
        HTTPS_PROXY: "http://127.0.0.1:10808",
        HTTP_PROXY: "http://127.0.0.1:10808",
      },
      stdio: "ignore",
    });
    cf.apiToken = readCredentials().token;
    credentials.token = cf.apiToken;
  };
  const name = "palsproxy-rpc-test-" + randomBytes(8).toString("hex"),
    token = randomBytes(32).toString("hex");
  const record: {
    name: string;
    phase: string;
    cleanup: string[];
    cleanup_error_status?: number | null;
    recovery?: string;
    namespace_ids?: string[];
    schedules?: string[];
    failure?: { status: number | null; codes: number[]; name: string };
  } = { name, phase: "prepared", cleanup: [] as string[] };
  const save = () =>
    writeFile(
      resolve(input.folder, "worker-resources.json"),
      JSON.stringify(record, null, 2) + "\n",
      { mode: 0o600 },
    );
  await save();
  const config = resolve(input.folder, "wrangler.jsonc"),
    secretFile = resolve(input.folder, "worker-secrets.json"),
    entry = resolve(input.folder, "worker.ts");
  await writeFile(
    entry,
    `export default {async fetch(request,env){
 if(request.headers.get('Authorization')!=='Bearer '+env.TEST_TOKEN)return new Response(null,{status:401});
 if(request.method!=='POST')return new Response(null,{status:405});
 const body=await request.text();if(body.length>4096)return new Response(null,{status:413});
 try {const start=Date.now();const response=await fetch(env.RPC_URL,{method:'POST',headers:{apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'},body,redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(response.status>=300 && response.status<400)return Response.json({code:'rpc_redirect_rejected'},{status:502});
 return new Response(response.body,{status:response.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Test-Upstream-Ms':String(Date.now()-start)}});
 }catch(error){const message=String(error?.message??'');const phase=/TLS|certificate|ssl/i.test(message)?'tls':/timeout|abort/i.test(message)?'timeout':/network|connect|fetch/i.test(message)?'network':'other';return Response.json({code:'rpc_transport_failed',phase,error_name:['TypeError','TimeoutError','AbortError','Error'].includes(error?.name)?error.name:'other'},{status:503});}
}};`,
    { mode: 0o600 },
  );
  await writeFile(
    config,
    JSON.stringify({
      name,
      account_id: account,
      main: input.application?.entry ?? entry,
      compatibility_date: "2026-08-06",
      workers_dev: true,
      minify: true,
      ...(input.application
        ? {
            rules: [
              {
                type: "CompiledWasm",
                globs: ["**/*.wasm", "**/wasm"],
                fallthrough: true,
              },
            ],
          }
        : {}),
      ...(input.application?.backgroundCrons?.length
        ? {
            durable_objects: {
              bindings: [
                {
                  name: "BACKGROUND_RUNNER",
                  class_name: "BackgroundTaskRunner",
                },
              ],
            },
            exports: {
              BackgroundTaskRunner: {
                type: "durable-object",
                storage: "sqlite",
              },
            },
          }
        : {}),
      observability: { enabled: false },
      vars: input.application
        ? {
            ...input.application.vars,
            SUPABASE_URL: input.origin,
            SUPABASE_IDENTITY_FUNCTION: input.rpc,
          }
        : { RPC_URL: input.origin + "/rest/v1/rpc/" + input.rpc },
    }),
    { mode: 0o600 },
  );
  await writeFile(
    secretFile,
    JSON.stringify({
      TEST_TOKEN: token,
      SUPABASE_SECRET_KEY: input.apiKey,
      ...(input.application
        ? {
            SETUP_SECRET: input.application.setupSecret,
            ...(input.application.nodeSecrets
              ? {
                  SITE_DNS_TOKEN: input.application.nodeSecrets.dnsToken,
                  CERTIFICATE_ISSUER_ACCOUNT_JWK:
                    input.application.nodeSecrets.accountJWK,
                }
              : {}),
            ...(input.application.dataEncryptionKey
              ? { DATA_ENCRYPTION_KEY: input.application.dataEncryptionKey }
              : {}),
          }
        : {}),
    }),
    { mode: 0o600 },
  );
  let started = false,
    closed = false;
  const dispose = async () => {
    if (closed) return;
    closed = true;
    try {
      if (started) {
        if (input.application?.backgroundCrons?.length) {
          cf.apiToken = readCredentials().token;
          try {
            await cf.workers.scripts.schedules.update(name, {
              account_id: account,
              body: [],
            });
          } catch (error) {
            if ((error as { status?: number }).status === 401) {
              refreshCredentials();
              await cf.workers.scripts.schedules.update(name, {
                account_id: account,
                body: [],
              });
            } else if ((error as { status?: number }).status !== 404)
              throw error;
          }
          const owned = [];
          for await (const namespace of cf.durableObjects.namespaces.list({
            account_id: account,
          })) {
            if (namespace.script === name) {
              if (namespace.class !== "BackgroundTaskRunner" || !namespace.id)
                throw Error("Unexpected test namespace");
              owned.push(namespace.id);
            }
          }
          record.namespace_ids = owned;
          await save();
          if (owned.length) {
            const retiredEntry = resolve(input.folder, "retired-worker.ts"),
              retiredConfig = resolve(input.folder, "retired-wrangler.jsonc");
            await writeFile(
              retiredEntry,
              "export default {fetch(){return new Response(null,{status:404});}}",
              { mode: 0o600 },
            );
            await writeFile(
              retiredConfig,
              JSON.stringify({
                name,
                account_id: account,
                main: retiredEntry,
                compatibility_date: "2026-08-06",
                workers_dev: false,
                exports: {
                  BackgroundTaskRunner: {
                    type: "durable-object",
                    state: "deleted",
                  },
                },
                triggers: { crons: [] },
                observability: { enabled: false },
              }),
              { mode: 0o600 },
            );
            const retirementLog = await open(
              resolve(input.folder, "worker-retire.log"),
              "a",
              0o600,
            );
            try {
              execFileSync(
                "pnpm",
                ["exec", "wrangler", "deploy", "--config", retiredConfig],
                {
                  timeout: 90000,
                  env: {
                    ...process.env,
                    CLOUDFLARE_API_TOKEN: cf.apiToken ?? undefined,
                    HTTPS_PROXY: "http://127.0.0.1:10808",
                    HTTP_PROXY: "http://127.0.0.1:10808",
                  },
                  stdio: ["ignore", retirementLog.fd, retirementLog.fd],
                },
              );
            } catch (error) {
              // The final API lookup may fail after a successful tombstone upload.
              const output = await readFile(
                resolve(input.folder, "worker-retire.log"),
                "utf8",
              );
              if (
                !output.includes("Uploaded " + name) ||
                !output.includes("[code: 10007]")
              )
                throw error;
            } finally {
              await retirementLog.close();
            }
          }
          for await (const namespace of cf.durableObjects.namespaces.list({
            account_id: account,
          })) {
            if (
              namespace.script === name ||
              (namespace.id && owned.includes(namespace.id))
            )
              throw Error("Test namespace remains");
          }
          record.cleanup.push("background_namespace_absence_verified");
        }
        // Wrangler can refresh OAuth during upload; don't retain its older token for cleanup.
        cf.apiToken = readCredentials().token;
        try {
          await cf.workers.scripts.delete(name, { account_id: account });
          record.cleanup.push("worker_deleted");
        } catch (e) {
          if ((e as { status?: number }).status !== 404) throw e;
        }
        try {
          await cf.workers.scripts.settings.get(name, { account_id: account });
          throw Error("Owned test Worker remains");
        } catch (e) {
          if ((e as { status?: number }).status !== 404) throw e;
        }
        record.cleanup.push("worker_absence_verified");
      }
    } catch (error) {
      record.cleanup_error_status =
        (error as { status?: number }).status ?? null;
      record.cleanup.push("worker_cleanup_pending");
      throw Error("Cloud RPC test cleanup pending; private manifest retained");
    } finally {
      await unlink(secretFile).catch(() => {});
      await save();
      await proxy.close();
    }
  };
  try {
    let subdomain;
    try {
      subdomain = await cf.workers.subdomains.get({ account_id: account });
    } catch (error) {
      if ((error as { status?: number }).status !== 401) throw error;
      refreshCredentials();
      subdomain = await cf.workers.subdomains.get({ account_id: account });
    }
    const origin =
      "https://" + name + "." + subdomain.subdomain + ".workers.dev";
    if (input.application) {
      const configObject = JSON.parse(await readFile(config, "utf8"));
      configObject.vars.APP_ORIGIN = origin;
      await writeFile(config, JSON.stringify(configObject), { mode: 0o600 });
    }
    started = true;
    record.phase = "upload_started";
    await save();
    const log = await open(
      resolve(input.folder, "worker-deploy.log"),
      "a",
      0o600,
    );
    try {
      execFileSync(
        "pnpm",
        [
          "exec",
          "wrangler",
          "deploy",
          "--config",
          config,
          "--secrets-file",
          secretFile,
        ],
        {
          timeout: 90000,
          env: {
            ...process.env,
            CLOUDFLARE_API_TOKEN: credentials.token,
            HTTPS_PROXY: "http://127.0.0.1:10808",
            HTTP_PROXY: "http://127.0.0.1:10808",
          },
          stdio: ["ignore", log.fd, log.fd],
        },
      );
    } catch (error) {
      // Wrangler can upload successfully then fail its subsequent Workers API lookup.
      // Recover only that observed case and confirm the same owned script exists.
      const output = await readFile(
        resolve(input.folder, "worker-deploy.log"),
        "utf8",
      );
      if (
        !output.includes("Uploaded " + name) ||
        !output.includes("[code: 10007]")
      )
        throw error;
      cf.apiToken = readCredentials().token;
      await cf.workers.scripts.settings.get(name, { account_id: account });
      await cf.workers.scripts.subdomain.create(name, {
        account_id: account,
        enabled: true,
        previews_enabled: false,
      });
      record.recovery = "uploaded_script_verified_route_enabled";
      await save();
    } finally {
      await log.close();
    }
    if (input.application?.backgroundCrons?.length) {
      cf.apiToken = readCredentials().token;
      await cf.workers.scripts.schedules.update(name, {
        account_id: account,
        body: input.application.backgroundCrons.map((cron) => ({ cron })),
      });
      const schedules = await cf.workers.scripts.schedules.get(name, {
        account_id: account,
      });
      record.schedules = schedules.schedules.map((s) => s.cron).sort();
      if (
        JSON.stringify(record.schedules) !==
        JSON.stringify([...input.application.backgroundCrons].sort())
      )
        throw Error("Test schedules mismatch");
    }
    record.phase = "deployed";
    await save();
    const denied = await undici.fetch(origin, {
      dispatcher: proxy,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!input.application && denied.status !== 401)
      throw Error("Test Worker authorization failed");
    return {
      dispose,
      api: (
        path: string,
        method = "GET",
        body?: unknown,
        headers: Record<string, string> = {},
      ) =>
        undici.fetch(origin + path, {
          dispatcher: proxy,
          method,
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            ...headers,
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        }) as Promise<Response>,
      request: async (body: unknown) => {
        const response = await undici.fetch(origin, {
          dispatcher: proxy,
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        });
        const data = (await response.json().catch(() => null)) as Record<
          string,
          unknown
        > | null;
        return {
          status: response.status,
          data,
          code: typeof data?.code === "string" ? data.code : undefined,
          upstreamMs: Number(response.headers.get("X-Test-Upstream-Ms")),
        };
      },
    };
  } catch (error) {
    const e = error as {
      status?: number;
      errors?: { code?: number }[];
      name?: string;
    };
    record.failure = {
      status: typeof e.status === "number" ? e.status : null,
      codes: (e.errors ?? []).flatMap((x) =>
        typeof x.code === "number" ? [x.code] : [],
      ),
      name: [
        "Error",
        "APIError",
        "AuthenticationError",
        "PermissionDeniedError",
        "APIConnectionError",
        "APIConnectionTimeoutError",
      ].includes(e.name ?? "")
        ? e.name!
        : "other",
    };
    await dispose();
    throw Error("Cloud RPC test preparation failed; private log retained");
  }
}
