import {runSyncAfterInterval,requestAfterSourceInterval,refreshAfterInterval} from "./fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  sourceSchema,
  sourceCreateSchema,
  type SourceImportFormat,
} from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
type Fixture = Awaited<ReturnType<typeof circleFixture>>;
const uri =
  "ss://" +
  btoa("aes-128-gcm:synthetic-import-settings") +
  "@edge.example.invalid:443#Node";
const input = {
  name: "Import settings",
  kind: "subscription_url",
  url: "https://upstream.example.invalid/sub?token=synthetic-import-settings",
};
const yaml =
  "proxies:\n - name: Node\n   type: ss\n   server: edge.example.invalid\n   port: 443\n   cipher: aes-128-gcm\n   password: synthetic-import-settings\n";
async function create(f: Fixture, format?: SourceImportFormat) {
  const r = await requestAfterSourceInterval(f,"/sources", "alice", "POST", {
    ...input,
    ...(format ? { input_format: format } : {}),
  });
  assert.equal(r.status, 201, await r.clone().text());
  return sourceSchema.parse(await r.json());
}
async function current(f: Fixture, id: string) {
  return sourceSchema.parse(
    await (await requestAfterSourceInterval(f,`/sources/${id}`, "alice")).json(),
  );
}
function adapter(f: Fixture, action: () => Promise<string> = async () => uri) {
  const fetcher = new SourceFetcher(f.env);
  fetcher.fetch = action;
  return fetcher;
}
function save(
  f: Fixture,
  id: string,
  revision: number,
  format: SourceImportFormat,
  who = "alice",
) {
  return requestAfterSourceInterval(f,
    `/sources/${id}/import-settings`,
    who,
    "PUT",
    { input_format: format },
    { "If-Match": `"${revision}"` },
  );
}

test("creation persists the requested format for first sync and does not change legacy default request normalization", async (t) => {
  const f = await circleFixture(t);
  assert.equal("input_format" in sourceCreateSchema.parse(input), false);
  for (const [format, text] of [
    ["auto", uri],
    ["uri", uri],
    ["base64-uri", btoa(uri)],
    ["clash", yaml],
  ] as const) {
    const s = await create(f, format);
    assert.equal(s.remote!.input_format, format);
    assert.equal(s.remote!.format, null);
    await runSyncAfterInterval(
      f.env,
      s.remote!.sync!.id,
      adapter(f, async () => text),
    );
    const after = await current(f, s.id);
    assert.equal(after.nodes.length, 1);
    assert.equal(after.remote!.input_format, format);
    assert.equal(after.remote!.format, format === "auto" ? "uri" : format);
  }
  const mismatch = await create(f, "clash");
  await assert.rejects(
    () =>
      runSyncAfterInterval(f.env, mismatch.remote!.sync!.id, adapter(f)),
    { code: "source_format_mismatch" },
  );
  const failed = await current(f, mismatch.id);
  assert.equal(failed.remote!.input_format, "clash");
  assert.equal(failed.remote!.format, null);
  assert.deepEqual(failed.nodes, []);
});

test("saving changed import settings queues one refresh and keeps the last snapshot on failure", async (t) => {
  const f = await circleFixture(t),
    s = await create(f);
  await runSyncAfterInterval(f.env, s.remote!.sync!.id, adapter(f));
  const before = await current(f, s.id),
    remote = await f.db
      .prepare("SELECT * FROM source_remote WHERE source_id=?")
      .bind(s.id)
      .first<any>();
  assert.equal((await save(f, s.id, before.revision, "clash")).status, 200);
  let after = await current(f, s.id);
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.snapshot_id, before.snapshot_id);
  assert.deepEqual(after.nodes, before.nodes);
  assert.equal(after.remote!.input_format, "clash");
  assert.equal(after.remote!.format, "uri");
  assert.equal(after.remote!.last_success_at, before.remote!.last_success_at);
  assert.equal(after.remote!.sync?.state, "queued");
  await assert.rejects(() => runSyncAfterInterval(f.env,after.remote!.sync!.id,adapter(f)), {
    code: "source_format_mismatch",
  });
  after = await current(f, s.id);
  assert.equal(after.snapshot_id, before.snapshot_id);
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.remote!.format, "uri");
  assert.equal(after.remote!.last_error, "source_format_mismatch");
  assert.equal(
    (await f.db
      .prepare("SELECT sealed_url FROM source_remote WHERE source_id=?")
      .bind(s.id)
      .first<any>())!.sealed_url,
    remote.sealed_url,
  );
  assert.equal((await save(f, s.id, after.revision, "auto")).status, 200);
  after = await current(f, s.id);
  await runSyncAfterInterval(f.env,after.remote!.sync!.id,adapter(f));
  after = await current(f, s.id);
  assert.equal(after.remote!.sync!.state, "succeeded");
  assert.equal(after.remote!.last_error, null);
  const queued = await create(f);
  assert.equal((await save(f, queued.id, queued.revision, "uri")).status, 200);
  const job = await f.db
    .prepare("SELECT * FROM source_sync_jobs WHERE id=?")
    .bind(queued.remote!.sync!.id)
    .first<any>();
  assert.equal(job.state, "cancelled");
  assert.equal(job.authorization_sealed, null);
  assert.equal(job.error_code, "source_import_settings_changed");
  assert.equal(
    await runSyncAfterInterval(f.env, job.id, adapter(f)),
    false,
  );
});

test("settings changed during an in-flight replacement prevent any old snapshot or URL from committing", async (t) => {
  const f = await circleFixture(t),
    s = await create(f);
  await runSyncAfterInterval(f.env, s.remote!.sync!.id, adapter(f));
  const before = await current(f, s.id),
    sealedBefore = await f.db
      .prepare("SELECT sealed_url FROM source_remote WHERE source_id=?")
      .bind(s.id)
      .first("sealed_url"),
    p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 0,
    };
  let fetched = 0;
  const service = new SourceService(
    f.env,
    p,
    adapter(f, async () => {
      fetched++;
      assert.equal((await save(f, s.id, before.revision, "clash")).status, 200);
      return uri.replace("#Node", "#Stale%20replacement");
    }),
  );
  await assert.rejects(
    () => refreshAfterInterval(service,s.id, before.revision, input.url + "&replacement=1"),
    { code: "revision_conflict" },
  );
  const after = await current(f, s.id);
  assert.equal(fetched, 1);
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.snapshot_id, before.snapshot_id);
  assert.equal(after.remote!.input_format, "clash");
  assert.equal(after.remote!.sync!.state, "queued");
  assert.deepEqual(after.nodes, before.nodes);
  assert.equal(
    await f.db
      .prepare("SELECT sealed_url FROM source_remote WHERE source_id=?")
      .bind(s.id)
      .first("sealed_url"),
    sealedBefore,
  );
  const job = await f.db
    .prepare(
      "SELECT authorization_sealed,replacement_sealed FROM source_sync_jobs WHERE source_id=? AND state='cancelled'",
    )
    .bind(s.id)
    .first<any>();
  assert.equal(job.authorization_sealed, null);
  assert.equal(job.replacement_sealed, null);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM source_snapshots WHERE source_id=?")
      .bind(s.id)
      .first("n"),
    2,
  );
});

test("import settings enforce ownership, active credentials, kind, lifecycle and stale revisions", async (t) => {
  const f = await circleFixture(t),
    s = await create(f);
  const read = await f.createKey("bob"),
    write = await f.createKey("alice"),
    outside = await f.createKey("owner");
  assert.equal((await save(f, s.id, 1, "uri", "bob")).status, 404);
  assert.equal((await save(f, s.id, 1, "uri", "owner")).status, 404);
  assert.equal((await save(f, s.id, 1, "uri", read.token)).status, 404);
  assert.equal((await save(f, s.id, 1, "uri", outside.token)).status, 404);
  assert.equal((await save(f, s.id, 1, "uri", write.token)).status, 200);
  assert.equal((await save(f, s.id, 1, "auto", write.token)).status, 409);
  for (const body of [
    { input_format: "unknown" },
    { input_format: "auto", url: "synthetic-secret" },
    { input_format: null },
  ]) {
    const r = await requestAfterSourceInterval(f,
      `/sources/${s.id}/import-settings`,
      "alice",
      "PUT",
      body,
      { "If-Match": '"2"' },
    );
    assert.equal(r.status, 400);
    assert.ok(!(await r.text()).includes("synthetic-secret"));
  }
  await f.db
    .prepare("UPDATE sources SET refresh_paused=1 WHERE id=?")
    .bind(s.id)
    .run();
  assert.equal((await save(f, s.id, 2, "auto")).status, 409);
  await f.db
    .prepare("UPDATE sources SET status='archived' WHERE id=?")
    .bind(s.id)
    .run();
  assert.equal((await save(f, s.id, 2, "uri")).status, 409);
  const manual = await (
    await requestAfterSourceInterval(f,"/sources", "alice", "POST", {
      name: "Manual",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "edge.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-manual",
        },
      ],
    })
  ).json();
  assert.equal((await save(f, manual.id, 1, "auto")).status, 400);
  const schema = await (await requestAfterSourceInterval(f,"/openapi.json", "alice")).json();
  const operation = schema.paths["/api/v1/sources/{id}/import-settings"].put;
  assert.equal(operation.operationId, "updateSourceImportSettings");
  assert.equal(operation["x-required-scope"], undefined);
  assert.ok(
    operation.parameters.some((p: any) => p.name === "If-Match" && p.required),
  );
});

test("revoking the Key after preparation rolls back settings, source revision, task cancellation and audit", async (t) => {
  const f = await circleFixture(t),
    s = await create(f),
    policy = {
      ...f.policy,
      sources: { existing_ids: [s.id], allow_create: false },
    },
    key = await f.createKey("alice");
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    created_at: 0,


  };
  const service = new SourceService(f.env, p),
    original = service.repo.importSettings.bind(service.repo);
  service.repo.importSettings = async (...args) => {
    await f.db
      .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
      .bind(key.key.id)
      .run();
    return original(...args);
  };
  await assert.rejects(
    () => service.importSettings(s.id, 1, { input_format: "clash" }),
    { code: "revision_conflict" },
  );
  const after = await current(f, s.id);
  assert.equal(after.revision, 1);
  assert.equal(after.remote!.input_format, "auto");
  assert.equal(after.remote!.sync!.state, "queued");
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) n FROM audit_events WHERE action='source.import_settings_updated' AND resource_id=?",
      )
      .bind(s.id)
      .first("n"),
    0,
  );
});

test("format migration preserves populated and pending source records, defaulting both to auto without changing snapshots or sharing", async (t) => {
  const f = await circleFixture(t),
    ready = await create(f),
    pending = await create(f);
  await runSyncAfterInterval(f.env, ready.remote!.sync!.id, adapter(f));
  const before = await Promise.all([
    current(f, ready.id),
    current(f, pending.id),
  ]);
  await f.db
    .prepare("ALTER TABLE source_remote DROP COLUMN input_format")
    .run();
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0039_source_import_format.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(migrationStatements(sql).map((s) => f.db.prepare(s)));
  assert.deepEqual(
    await Promise.all([current(f, ready.id), current(f, pending.id)]),
    before,
  );
  assert.equal(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,
    0,
  );
});


test("account usage follows the authorized source snapshot and exposes no raw header or URL", async (t) => {
  const f = await circleFixture(t);
  const expiry=Math.floor(Date.now()/1000)+86400;
  const response = await requestAfterSourceInterval(f, "/sources", "alice", "POST", {
    ...input,
    record:{monthly_cost:null,currency:"CNY",monthly_traffic_gb:null,notes:"",traffic_account:"owner-only-canary"},
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
  });
  assert.equal(response.status, 201);
  const source = sourceSchema.parse(await response.json());
  const fetcher = new SourceFetcher(f.env, async () => new Response(yaml + "\nproxy-groups:\n - name: AI\n   proxies: [Node]\n", {
    headers: { "Subscription-Userinfo": "upload=42; download=123; total=9000; expire="+expiry+"; other=private-canary" },
  }));
  await runSyncAfterInterval(f.env, source.remote!.sync!.id, fetcher);
  for (const who of ["alice", "bob"]) {
    const r = await requestAfterSourceInterval(f, `/sources/${source.id}`, who);
    const text = await r.text();
    assert(!text.includes("private-canary"));
    assert(!text.includes(input.url));
    const readSource = sourceSchema.parse(JSON.parse(text));
    assert.equal(readSource.record.traffic_account,who==="alice"?"owner-only-canary":undefined);
    assert.deepEqual(readSource.nodes[0]?.upstream_groups, ["AI"]);
    assert.deepEqual(readSource.remote?.usage, {
      upload: 42, download: 123, total: 9000, expire: expiry,
    });
    const spec={name:"Private family",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]};
    const invalid=await f.request("/subscriptions",who,"POST",{...spec,quota:{mode:"once",bytes:"3000"}});
    assert.equal((await invalid.json()).error.code,"quota_ineligible");
    const created=await f.request("/subscriptions",who,"POST",{...spec,disclose_usage:true});
    assert.equal(created.status,201);
    const sub=await created.json(),path="/subscriptions/"+sub.id;
    const {url}=await (await f.request(path+"/link",who)).json();
    const download=()=>f.request(new URL(url).pathname.replace("/api/v1",""),"unknown");
    const enabled=await download();
    assert.equal(enabled.status,200);
    assert.equal(enabled.headers.get("Subscription-Userinfo"),who==="alice"?"upload=42; download=123; total=9000":null);
    assert.equal(enabled.headers.has("PalsProxy-Usage"),who==="alice");
    const profile=await enabled.text();
    assert.equal(profile.includes("# PP account"),who==="alice");
    assert.ok(!profile.includes("owner-only-canary"));
    const changed=await f.request(path,who,"PUT",{...spec,disclose_usage:false},{"If-Match":'"1"'});
    assert.equal(changed.status,200);
    const privateRead=await download();
    assert.equal(privateRead.status,200);
    assert.ok(!privateRead.headers.has("Subscription-Userinfo")&&!privateRead.headers.has("PalsProxy-Usage"));
    assert.ok(!(await privateRead.text()).includes("# PP account"));
    const exported=await f.request(path+"/configuration",who,"POST",{});
    assert.equal(exported.status,200);
    assert.ok(!(await exported.text()).includes("# PP account"));
  }
});

test("an imported group alone can select a node for saving and downloading", async (t) => {
  let member = "FirstLine", groupName = "Japan";
  const f = await circleFixture(t, {
    runtime: true, origin: "http://127.0.0.1:18839", ipMode: "local",
    outboundService: async () => new Response(
      yaml.replace("name: Node", "name: FirstLine") +
      yaml.slice("proxies:\n".length).replace("name: Node", "name: NextLine").replace("443", "444") +
      "\nproxy-groups:\n - name: " + groupName + "\n   type: fallback\n   interval: 300\n   proxies: [" + member + "]\n",
    ),
  });
  let source = await create(f, "clash");
  const deadline = Date.now() + 15000;
  while (["queued", "running"].includes(source.remote!.sync!.state)) {
    assert(Date.now() < deadline);
    await new Promise((resolve) => setTimeout(resolve, 50));
    source = await current(f, source.id);
  }
  assert.equal(source.remote!.sync!.state, "succeeded");
  assert.deepEqual(source.nodes[0].upstream_groups, ["Japan"]);
  const saved = await f.request("/subscriptions", "alice", "POST", {
    name: "Regional import",
    target: "clash-meta",
    inputs: [{
      source_id: source.id, required: true,
      selector: { mode: "rules", regions: ["JP"], name_contains: "", protocols: [] },
    }],
  });
  assert.equal(saved.status, 201, (await saved.clone().json()).error?.code);
  const sub = await saved.json();
  assert.equal(sub.base_node_count, 1);
  const link = await (await f.request(`/subscriptions/${sub.id}/link`, "alice")).json();
  const download = async () => {
    const response = await f.dispatch(link.url, { method: "GET", headers: {} });
    assert.equal(response.status, 200);
    return response.text();
  };
  const first = await download();
  assert(first.includes("FirstLine") && !first.includes("NextLine"));
  // A second subscriber retains the upstream strategy, with no region filter.
  assert.equal(source.upstream_policies?.[0].members[0], 0);
  const preserved = await f.request("/subscriptions", "alice", "POST", {
    name: "Follow Japan", target: "clash-meta",
    inputs: [{source_id: source.id, required: true, selector: {mode:"all"}}],
    routing: {custom:{
      groups:[{id:"daily",name:"Daily",type:"select",members:[
        {kind:"nodes",source_id:source.id,upstream_group:"Japan",preserve_group:true},
      ]}],
      rules:[{type:"MATCH",policy:{kind:"group",id:"daily"}}],
    }},
  });
  assert.equal(preserved.status,201);
  const followId = (await preserved.json()).id;
  const preview = () => f.request("/subscriptions/"+followId+"/configuration-preview", "alice","POST",{target:"clash-meta"});
  const initial = await preview();
  assert.equal(initial.status,200);
  const initialBody = (await initial.json()).yaml;
  const incompatible = await f.request("/subscriptions/"+followId+"/configuration-preview", "alice","POST",{target:"sing-box"});
  assert.equal((await incompatible.json()).error?.code, "sing_box_unsupported_fallback");
  assert(initialBody.includes("FirstLine") && initialBody.includes("interval: 300") && !initialBody.includes("NextLine"));
  member = "NextLine";
  const refreshed = await requestAfterSourceInterval(f, "/sources/" + source.id + "/refresh",
    "alice", "POST", {}, { "If-Match": JSON.stringify(String(source.revision)) });
  assert.equal(refreshed.status, 200);
  const next = await download();
  assert(next.includes("NextLine") && !next.includes("FirstLine"));
  const nextBody = (await (await preview()).json()).yaml;
  assert(nextBody.includes("NextLine") && !nextBody.includes("FirstLine"));
  groupName = "Renamed";
  const revision = (await current(f,source.id)).revision;
  const renamed = await requestAfterSourceInterval(f, "/sources/"+source.id+"/refresh",
    "alice","POST",{},{"If-Match":JSON.stringify(String(revision))});
  assert.equal(renamed.status,200);
  const unavailable = await preview();
  assert(!unavailable.ok && unavailable.status < 500);
  assert(!(await unavailable.text()).includes("NextLine"));
});

test("pasted subscriptions create private manual snapshots without fetching or storing raw text", async (t) => {
  const f = await circleFixture(t);
  const fetch = t.mock.method(SourceFetcher.prototype, "fetch", async () => uri);
  const { token } = await f.createKey("alice");
  const createText = (content: string, key = crypto.randomUUID()) =>
    f.request("/sources", token, "POST", {
      name: "Pasted", kind: "subscription_text", content,
    }, { "Idempotency-Key": key });

  for (const content of ["  ", "broken: [", uri + "\nnot-a-node"]) {
    assert.equal((await createText(content)).status, 400);
  }
  assert.equal((await createText("A".repeat(131072))).status, 413);
  assert.equal((await (await f.request("/sources", "alice")).json()).items.length, 0);
  assert.equal(sourceCreateSchema.safeParse({ ...input, kind: "subscription_text", content: uri }).success, false);

  const withAlias = yaml +
    yaml.slice("proxies:\n".length).replace("name: Node", "name: Alias") +
    "proxy-groups: [{name: Japan, type: select, proxies: [Node]}]\n";
  for (const content of [uri, btoa(uri), withAlias]) {
    const key = crypto.randomUUID();
    const response = await createText(content, key);
    assert.equal(response.status, 201);
    const body = await response.text();
    for (const secret of [content, "synthetic-import-settings", "edge.example.invalid"])
      assert.ok(!body.includes(secret));
    const source = sourceSchema.parse(JSON.parse(body));
    assert.equal(source.kind, "manual");
    assert.equal(source.remote, null);
    assert.equal(source.sharing.visibility, "private");
    assert.deepEqual(source.nodes.map(n => n.name), content === withAlias ? ["Node", "Alias"] : ["Node"]);
    assert.equal((await f.request("/sources/" + source.id, "bob")).status, 404);
    assert.deepEqual(await (await createText(content, key)).json(), source);
    assert.equal((await createText(uri + "#changed", key)).status, 409);
    if (content === withAlias) {
      assert.deepEqual(source.nodes[0].upstream_groups, ["Japan"]);
      const add = await f.request("/sources/" + source.id + "/nodes", "alice", "POST", {
        node: { protocol: "ss", name: "Other", server: "other.example.invalid", port: 443,
          cipher: "aes-128-gcm", password: "synthetic-other" },
      }, { "If-Match": '"1"' });
      assert.equal(add.status, 201);
      assert.deepEqual((await current(f, source.id)).nodes.slice(0, 2), source.nodes);
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
  const rows = (await f.db.prepare("SELECT * FROM source_snapshots").all()).results;
  assert.equal(rows.length, 4);
  for (const secret of ["synthetic-import-settings", "edge.example.invalid", btoa(uri)])
    assert.ok(!JSON.stringify(rows).includes(secret));
});

test("locally parsed imports revalidate credentials and hints and keep the same source semantics", async (t) => {
  const f = await circleFixture(t);
  const fetch = t.mock.method(SourceFetcher.prototype, "fetch", async () => uri);
  const { token } = await f.createKey("alice");
  const node = {
    name: "Local", protocol: "ss", cipher: "aes-128-gcm",
    server: "edge.example.invalid", password: "synthetic-local-only", port: 443,
  };
  const route = { hostname: "ai.example", purpose: "ai" };
  const input = {
    name: "Parsed", kind: "imported_nodes",
    nodes: [node, { ...node, name: "Alias" }],
    upstream_groups: [["Local", ["AI"]]],
    upstream_routes: [["Local", [route]]],
  };
  for (const extra of [
    { content: "not accepted" }, { nodes: [{ ...node, port: 0 }] },
    { nodes: new Array(501).fill(node) },
    { upstream_groups: [["Local", ["https://example.invalid"]]] },
    { upstream_routes: [["Local", [{ ...route, hostname: "*" }]]] },
  ]) {
    assert.equal((await f.request("/sources", token, "POST", { ...input, ...extra })).status, 400);
  }
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  const create = () => f.request("/sources", token, "POST", input, headers);
  const response = await create();
  assert.equal(response.status, 201);
  const source = sourceSchema.parse(await response.json());
  assert.equal(source.kind, "manual");
  assert.equal(source.remote, null);
  assert.equal(source.sharing.visibility, "private");
  assert.equal(source.nodes.length, 2);
  assert.deepEqual(source.nodes[0].upstream_groups, ["AI"]);
  assert.deepEqual(source.nodes[0].upstream_routes, [route]);
  assert.equal(source.nodes[1].upstream_routes, undefined);
  assert.ok(!JSON.stringify(source).includes(node.password));
  assert.deepEqual(await (await create()).json(), source);
  assert.equal((await f.request("/sources/" + source.id, "bob")).status, 404);
  assert.equal(fetch.mock.callCount(), 0);
});
