import { createTestWorker } from "./miniflare.ts";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { build } from "esbuild";
import {
  Request as RuntimeRequest,
  Response as RuntimeResponse,
} from "miniflare";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Bindings } from "../../src/types.ts";
import { backgroundCrons } from "../../src/domain/background-schedule.ts";
/** Real workerd scheduled -> existing SQLite DO -> real isolated Supabase RPC.
 * Only the synthetic upstream is replaced; Node forwards RPC over the test proxy.
 */
export async function sourceRefreshRuntime(t: TestContext, env: Bindings) {
  const bundle = await build({
    entryPoints: [
      fileURLToPath(new URL("../../src/entry-supabase.ts", import.meta.url)),
    ],
    conditions: ["workerd"],
    external: ["*.bin"],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
    plugins: [
      {
        name: "test-wasm",
        setup(builder) {
          builder.onResolve({ filter: /refresh_tls\.wasm$/ }, () => ({
            path: "./refresh_tls.wasm",
            external: true,
          }));
          builder.onResolve(
            { filter: /^@jitl\/quickjs-wasmfile-release-sync\/wasm$/ },
            () => ({ path: "./quickjs.wasm", external: true }),
          );
        },
      },
    ],
  });
  let upstreamFetches = 0;
  const actions = new Set<string>();
  const mf = createTestWorker({
    host: "127.0.0.1",
    port: 0,
    compatibilityDate: "2026-08-06",
    modules: [
      {
        type: "ESModule",
        path: "entry.js",
        contents: bundle.outputFiles[0].text,
      },
      {
        type: "Data",
        path: "server-country-ipv4.bin",
        contents: await readFile(new URL("../../src/geoip/server-country-ipv4.bin", import.meta.url)),
      },
      {
        type: "CompiledWasm",
        path: "refresh_tls.wasm",
        contents: await readFile(
          new URL("../../src/egress/refresh_tls.wasm", import.meta.url),
        ),
      },
      {
        type: "CompiledWasm",
        path: "quickjs.wasm",
        contents: await readFile(
          fileURLToPath(
            import.meta.resolve("@jitl/quickjs-wasmfile-release-sync/wasm"),
          ),
        ),
      },
    ],
    bindings: {
      ...Object.fromEntries(
        Object.entries(env).filter(([, value]) => typeof value === "string"),
      ),
      BACKGROUND_EXECUTION_MODE: "durable",
    },
    durableObjects: {
      BACKGROUND_RUNNER: { className: "BackgroundTaskRunner", useSQLite: true },
    },
    outboundService: async (request: RuntimeRequest) => {
      const url = new URL(request.url);
      if (url.origin === env.SUPABASE_URL) {
        const body = await request.text();
        const parsed = JSON.parse(body) as { p_action?: string };
        if (parsed.p_action) actions.add(parsed.p_action);
        const response = await fetch(request.url, {
          method: request.method,
          headers: Object.fromEntries(request.headers),
          body,
        });
        return new RuntimeResponse(await response.arrayBuffer(), {
          status: response.status,
          headers: Object.fromEntries(response.headers),
        });
      }
      assert.equal(url.hostname, "runtime-periodic.example.invalid");
      upstreamFetches++;
      return new RuntimeResponse(
        "trojan://runtime-periodic@node.example.invalid:443?security=tls#Runtime",
      );
    },
  });
  t.after(() => mf.dispose());
  const worker = await mf.getWorker();
  return {
    async run() {
      const result = await worker.scheduled({
        cron: backgroundCrons.maintenance,
        scheduledTime: new Date(0),
      });
      assert.equal(result.outcome, "ok");
    },
    verify() {
      assert.equal(upstreamFetches, 2);
      for (const action of [
        "source_refresh_dispatch",
        "source_refresh_actor",
        "source_sync_claim",
        "source_replace",
      ])
        assert(actions.has(action), action);
    },
  };
}
