import {
  runSyncAfterInterval,
  requestAfterSourceInterval,
} from "./fixtures/source-interval.ts";
import {
  migrationStatements,
  beforeSourceLifecycle,
} from "./fixtures/migration-statements.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { SourceService } from "../src/services/sources.ts";
import { sourceSchema } from "@palsproxy/contracts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { digest } from "../src/services/setup.ts";
import { unseal } from "../src/crypto/secrets.ts";
const url =
  "https://upstream.example.invalid/subscription?token=synthetic-private-url";
const input = { name: "Imported", kind: "subscription_url", url };
const uri =
  "ss://" +
  btoa("aes-128-gcm:synthetic-password") +
  "@edge.example.invalid:443#Node";
function bridge(t: any, f: any) {
  const state = { text: uri, error: "", calls: 0, urls: [] as string[] };
  t.mock.method(
    globalThis,
    "fetch",
    async (endpoint: unknown, options: RequestInit) => {
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "manual");
      assert.equal(new Headers(options.headers).has("Authorization"), false);
      assert.equal(options.body, undefined);
      state.calls++;
      state.urls.push(String(endpoint));
      return new Response(state.error ? "private upstream error" : state.text, {
        status: state.error ? 502 : 200,
      });
    },
  );
  return state;
}
async function createSynced(
  f: Awaited<ReturnType<typeof circleFixture>>,
  body = input,
) {
  const response = await requestAfterSourceInterval(
    f,
    "/sources",
    "alice",
    "POST",
    body,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const pending = sourceSchema.parse(await response.json());
  await runSyncAfterInterval(f.env, pending.remote!.sync!.id);
  return sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + pending.id, "alice")
    ).json(),
  );
}
test("URL creation persists an encrypted pending source and its task atomically; replay never refetches", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f),
    h = { "Idempotency-Key": crypto.randomUUID() };
  const r = await requestAfterSourceInterval(
    f,
    "/sources",
    "alice",
    "POST",
    input,
    h,
  );
  assert.equal(r.status, 201);
  const source = sourceSchema.parse(await r.json());
  assert.deepEqual(source.nodes, []);
  assert.equal(source.remote!.last_success_at, null);
  assert.equal(source.remote!.sync!.state, "queued");
  assert.equal(state.calls, 0);
  const remote = await f.db.prepare("SELECT * FROM source_remote").first();
  assert.ok(!JSON.stringify(remote).includes(url));
  assert.equal(
    await unseal(
      f.env.DATA_ENCRYPTION_KEY,
      String(remote!.sealed_url),
      JSON.stringify(["source-url", source.id]),
    ),
    url,
  );
  const job = await f.db.prepare("SELECT * FROM source_sync_jobs").first();
  assert.ok(!JSON.stringify(job).includes("policy"));
  await SourceService.runPendingSyncs(f.env);
  assert.equal(state.calls, 1);
  const current = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  assert.equal(current.nodes.length, 1);
  assert.equal(current.remote!.sync!.state, "succeeded");
  assert.equal(current.revision, 2);
  assert.deepEqual(
    await (
      await requestAfterSourceInterval(f, "/sources", "alice", "POST", input, h)
    ).json(),
    source,
  );
  assert.equal(state.calls, 1);
  assert.ok(!JSON.stringify(current).includes("synthetic"));
  assert.equal(
    (await requestAfterSourceInterval(f, "/sources/" + source.id, "owner"))
      .status,
    404,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT authorization_sealed FROM source_sync_jobs")
      .first())!.authorization_sealed,
    null,
  );
});
test("refresh preserves node IDs and failed replacements retain the last good snapshot and upstream URL", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f);
  let source = await createSynced(f);
  const nodeId = source.nodes[0].id,
    firstSnapshot = source.snapshot_id;
  const refresh = (path = "refresh", body = {}) =>
    requestAfterSourceInterval(
      f,
      "/sources/" + source.id + "/" + path,
      "alice",
      path === "refresh" ? "POST" : "PUT",
      body,
      { "If-Match": '"' + source.revision + '"' },
    );
  assert.equal(
    (
      await requestAfterSourceInterval(
        f,
        `/sources/${source.id}/nodes/${nodeId}/metadata`,
        "alice",
        "PUT",
        { region: "JP", tags: ["upstream"] },
        { "If-Match": '"' + source.revision + '"' },
      )
    ).status,
    200,
  );
  source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  state.text = uri.replace("#Node", "#Renamed");
  assert.equal((await refresh()).status, 200);
  source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  assert.equal(source.nodes[0].id, nodeId);
  assert.deepEqual(source.nodes[0].metadata, {
    region: "JP",
    tags: ["upstream"],
  });
  assert.notEqual(source.snapshot_id, firstSnapshot);
  const good = source;
  state.error = "source_http_error";
  const rejected = await refresh("upstream", { url: url + "&bad=1" });
  assert.equal(rejected.status, 503);
  const { error } = await rejected.json();
  assert.equal(error.code, "source_http_error");
  assert.equal(error.upstream_status, 502);
  source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  assert.equal(source.snapshot_id, good.snapshot_id);
  assert.equal(source.revision, good.revision);
  assert.equal(source.remote!.sync!.state, "failed");
  assert.equal(source.remote!.last_error, "source_http_502");
  assert.equal(source.remote!.sync!.error_code, "source_http_502");
  state.error = "";
  assert.equal((await refresh()).status, 200);
  assert.equal(state.urls.at(-1), url);
  source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  assert.equal(source.remote!.last_error, null);
  const calls = state.calls;
  assert.equal(
    (
      await requestAfterSourceInterval(
        f,
        "/sources/" + source.id + "/refresh",
        "alice",
        "POST",
        {},
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(state.calls, calls);
  assert.equal(
    (await refresh("upstream", { url: url + "&replacement=1" })).status,
    200,
  );
  source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  assert.equal((await refresh()).status, 200);
  assert.equal(state.urls.at(-1), url + "&replacement=1");
});
test("failed first sync keeps the saved source; retry requires its owner's current write authorization", async (t) => {
  const f = await circleFixture(t);
  const state = bridge(t, f); state.error = "source_http_error";
  const pending = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources", "alice", "POST", input)
    ).json(),
  );
  await SourceService.runPendingSyncs(f.env);
  let source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + pending.id, "alice")
    ).json(),
  );
  assert.equal(source.remote!.sync!.state, "failed");
  assert.equal(source.remote!.last_error, "source_http_502");
  assert.equal(source.remote!.sync!.error_code, "source_http_502");
  assert.equal(source.nodes.length, 0);
  state.error = "";
  state.text = "vless://synthetic-secret@edge.example.invalid:443";
  const refresh = (who = "alice") =>
    requestAfterSourceInterval(
      f,
      "/sources/" + source.id + "/refresh",
      who,
      "POST",
      {},
      { "If-Match": '"' + source.revision + '"' },
    );
  const unsupported = await refresh();
  assert.equal(unsupported.status, 400);
  assert.ok(!(await unsupported.text()).includes("synthetic-secret"));
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM sources").first())!.n,
    1,
  );
  const calls = state.calls;
  assert.equal((await refresh("bob")).status, 404);
  const key = await f.createKey("bob");
  assert.equal((await refresh(key.token)).status, 404);
  assert.equal(state.calls, calls);
  state.text = uri;
  const writer = await f.createKey("alice");
  assert.equal((await refresh(writer.token)).status, 200);
  source = sourceSchema.parse(
    await (
      await requestAfterSourceInterval(f, "/sources/" + source.id, "alice")
    ).json(),
  );
  assert.equal(source.nodes.length, 1);
  assert.equal(source.remote!.sync!.state, "succeeded");
});
test("an owner can immediately resume a queued retry after upstream rejected the initial fetch", async (t) => {
  const f = await circleFixture(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return calls === 1 ? new Response(null, {status: 403}) : new Response(uri);
  });
  const saved = await f.request("/sources", "alice", "POST", input);
  const source = sourceSchema.parse(await saved.json());
  const first = source.remote!.sync!.id;
  await assert.rejects(SourceService.runSyncJob(f.env, first), {code: "source_upstream_auth_error"});
  // A previously deployed version could leave a manual retry queued during the site interval.
  const { id } = source;
  const token = f.cookies.alice.split("=")[1];
  const session = await f.auth.requireSession(token);
  const principal = {id:session.id, role:session.role, hash:await digest(token), kind:"session" as const, created_at:session.created_at};
  const service = new SourceService(f.env, principal);
  const queued = await service.syncJob(id, 1);
  await service.repo.enqueue(principal, queued);
  const failed = await service.owned(id);
  assert.equal(failed.remote?.sync?.state, "queued");
  assert.equal(failed.remote?.sync?.eligible_at ?? null, null);
  assert.equal(failed.remote?.last_success_at, null);
  const response = await f.request("/sources/"+id+"/refresh", "alice", "POST", {}, {"If-Match": '"1"'});
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(calls, 2);
  const refreshed = sourceSchema.parse(await (await f.request("/sources/"+id, "alice")).json());
  assert.equal(refreshed.nodes.length, 1);
  assert.equal(refreshed.remote?.sync?.id, queued.id);
  assert.equal(refreshed.remote?.sync?.state, "succeeded");
});

test("native fetch rejects local targets, bounds payloads and hides upstream errors", async () => {
  let calls = 0;
  const mock: typeof fetch = async () => {
    calls++;
    return new Response("ok");
  };
  const env = {} as any;
  await assert.rejects(
    () => new SourceFetcher(env, mock).fetch("https://127.0.0.1/"),
    { code: "source_url_blocked" },
  );
  assert.equal(calls, 0);
  const bad: typeof fetch = async () =>
    new Response("private traceback " + url, { status: 500 });
  await assert.rejects(
    () => new SourceFetcher(env, bad).fetch(url),
    (e: any) => e.code === "source_http_error" && !e.message.includes(url),
  );
  const large: typeof fetch = async () => new Response("x".repeat(1048577));
  await assert.rejects(() => new SourceFetcher(env, large).fetch(url), {
    code: "source_response_too_large",
  });
});
test("remote-source migration preserves existing manual sources, snapshots and grants on populated D1", async (t) => {
  const f = await circleFixture(t);
  const src = await (
    await requestAfterSourceInterval(f, "/sources", "alice", "POST", {
      name: "Keep",
      kind: "manual",
      nodes: [
        {
          name: "Keep",
          protocol: "ss",
          server: "example.com",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  // Reapply the actual table-rebuild migration to populated manual data; verify all dependent rows survive.
  // Later managed-binding triggers did not exist during the 0006 upgrade.
  await f.db.prepare("DROP TABLE source_managed_nodes").run();
  await f.db.prepare("DROP TABLE source_remote").run();
  await f.db
    .prepare(
      "ALTER TABLE source_sync_jobs DROP COLUMN replacement_headers_sealed",
    )
    .run();
  const restoreGovernance = await beforeSourceLifecycle(f.db);
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0006_remote_sources.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => f.db.prepare(s)),
  );
  // Restore later schema before exercising today's reader, which also queries managed bindings.
  for (const file of [
    "0022_managed_sources.sql",
    "0023_managed_bindings.sql",
    "0038_source_lifecycle.sql",
    "0039_source_import_format.sql",
    "0040_source_upstream_headers.sql",
    "0136_source_subscription_usage.sql",
    "0151_refresh_route.sql",
  ]) {
    const next = await readFile(
      new URL("../../../packages/database/migrations/" + file, import.meta.url),
      "utf8",
    );
    await f.db.batch(
      migrationStatements(next).map((statement) => f.db.prepare(statement)),
    );
  }
  const purposes = await readFile(new URL("../../../packages/database/migrations/0139_source_purposes.sql", import.meta.url), "utf8");
  await f.db.prepare(purposes.trim()).run();
  await restoreGovernance();
  assert.deepEqual(
    sourceSchema.parse(
      await (
        await requestAfterSourceInterval(f, "/sources/" + src.id, "alice")
      ).json(),
    ),
    src,
  );
  assert.equal(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,
    0,
  );
});

test("invalid refreshed nodes record a safe error while preserving the last good snapshot", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f);
  const s = await createSynced(f);
  state.text = uri + "\n" + uri.replace("#Node", "?unknown=1#Invalid");
  const r = await requestAfterSourceInterval(
    f,
    "/sources/" + s.id + "/refresh",
    "alice",
    "POST",
    {},
    { "If-Match": '"2"' },
  );
  assert.equal(r.status, 400);
  const current = await (
    await requestAfterSourceInterval(f, "/sources/" + s.id, "alice")
  ).json();
  assert.equal(current.remote.last_error, "source_unsupported_node");
  assert.equal(current.snapshot_id, s.snapshot_id);
  assert.equal(current.revision, 2);
});

test("same subscription URL shares its budget even when the upstream rotates all node credentials", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f);
  const a = await createSynced(f);
  const configured = await requestAfterSourceInterval(
    f,
    "/sources/" + a.id + "/distribution",
    "alice",
    "PUT",
    { enabled: true, max_unique_ips: 2, window_seconds: 21600 },
    { "If-Match": '"1"' },
  );
  assert.equal(configured.status, 200);
  state.text = uri.replace(
    btoa("aes-128-gcm:synthetic-password"),
    btoa("aes-128-gcm:rotated-password"),
  );
  const response = await requestAfterSourceInterval(
    f,
    "/sources",
    "alice",
    "POST",
    {
      ...input,
      name: "URL copy",
    },
  );
  assert.equal(response.status, 201, await response.clone().text());
  const b = await response.json();
  await runSyncAfterInterval(f.env, b.remote.sync.id);
  const ga = await (
    await requestAfterSourceInterval(
      f,
      "/sources/" + a.id + "/distribution",
      "alice",
    )
  ).json();
  const gb = await (
    await requestAfterSourceInterval(
      f,
      "/sources/" + b.id + "/distribution",
      "alice",
    )
  ).json();
  assert.equal(ga.id, gb.id);
  assert.equal(gb.enabled, true);
  assert.equal(gb.max_unique_ips, 2);
  const rows = JSON.stringify(
    (await f.db.prepare("SELECT * FROM source_limit_identities").all()).results,
  );
  assert.ok(!rows.includes("synthetic"));
  assert.ok(!rows.includes("rotated"));
  assert.ok(!rows.includes("https://"));
});

test("remote connection aliases retain distinct stable IDs, and identical rows appear once", async (t) => {
  const f = await circleFixture(t);
  const upstream = bridge(t, f);
  const alias = uri.replace("#Node", "#Stream");
  upstream.text = [uri, alias, uri].join("\n");
  const source = await createSynced(f);
  const ids = Object.fromEntries(source.nodes.map(node => [node.name, node.id]));
  assert.deepEqual(Object.keys(ids).sort(), ["Node", "Stream"]);
  assert.notEqual(ids.Node, ids.Stream);
  assert.equal(source.nodes.length, 2);

  upstream.text = [alias, uri].join("\n");
  const response = await requestAfterSourceInterval(f, "/sources/" + source.id + "/refresh", "alice",
    "POST", {}, { "If-Match": '"' + source.revision + '"' });
  assert.equal(response.status, 200);
  const refreshed = sourceSchema.parse(await (await f.request("/sources/" + source.id, "alice")).json());
  assert.deepEqual(refreshed.nodes.map(node => node.id), [ids.Stream, ids.Node]);
});
