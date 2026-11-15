import {
  runSyncAfterInterval,
  requestAfterSourceInterval,
  refreshAfterInterval,
} from "./fixtures/source-interval.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  sourceCreateSchema,
  sourceUpstreamSchema,
  sourceImportSettingsSchema,
  sourceUpstreamHeadersSchema,
  sourceSchema,
} from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { SourceService } from "../src/services/sources.ts";
import { SourceFetcher } from "../src/adapters/source-fetch.ts";
import { DistributionAdmission } from "../src/services/distribution-admission.ts";
import { digest } from "../src/services/setup.ts";
import { unseal } from "../src/crypto/secrets.ts";
import type { Principal } from "../src/services/principal.ts";
type Fixture = Awaited<ReturnType<typeof circleFixture>>;
const url = "https://upstream.example.invalid/sub?token=synthetic-url";
const input = { name: "Headers", kind: "subscription_url", url };
const headers = {
  Authorization: "Bearer synthetic-http-account",
  "User-Agent": "Synthetic-Client/1",
  Accept: "text/plain",
};
const uri =
  "ss://" +
  btoa("aes-128-gcm:synthetic-node") +
  "@edge.example.invalid:443#Node";
function bridge(t: any, f: Fixture) {
  const state = { calls: [] as any[], fail: false };
  t.mock.method(
    globalThis,
    "fetch",
    async (endpoint: any, options: RequestInit) => {
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "manual");
      const h = new Headers(options.headers);
      const sent = Object.fromEntries(
        ["Authorization", "User-Agent", "Accept"].flatMap((name) => {
          const value = h.get(name);
          return value &&
            value !== "PalsProxy/0.1" &&
            value !==
              "application/yaml, text/yaml, text/plain, application/json"
            ? [[name, value]]
            : [];
        }),
      );
      state.calls.push({
        url: String(endpoint),
        ...(Object.keys(sent).length ? { upstream_headers: sent } : {}),
      });
      return new Response(state.fail ? "private error" : uri, {
        status: state.fail ? 502 : 200,
      });
    },
  );
  return state;
}
async function create(
  f: Fixture,
  body: any = { ...input, upstream_headers: headers },
  who = "alice",
) {
  const r = await requestAfterSourceInterval(f, "/sources", who, "POST", body);
  assert.equal(r.status, 201, await r.clone().text());
  return sourceSchema.parse(await r.json());
}
async function current(f: Fixture, id: string, who = "alice") {
  return sourceSchema.parse(
    await (await requestAfterSourceInterval(f, `/sources/${id}`, who)).json(),
  );
}
async function sync(f: Fixture, s: any) {
  await runSyncAfterInterval(f.env, s.remote.sync.id);
  return current(f, s.id);
}
function save(f: Fixture, s: any, value: any, who = "alice") {
  return requestAfterSourceInterval(
    f,
    `/sources/${s.id}/import-settings`,
    who,
    "PUT",
    { input_format: "auto", ...value },
    { "If-Match": `"${s.revision}"` },
  );
}
function refresh(f: Fixture, s: any, body?: any) {
  return requestAfterSourceInterval(
    f,
    `/sources/${s.id}/${body ? "upstream" : "refresh"}`,
    "alice",
    body ? "PUT" : "POST",
    body ?? {},
    { "If-Match": `"${s.revision}"` },
  );
}
async function principal(f: Fixture): Promise<Principal> {
  return {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 0,
  };
}
async function stored(f: Fixture, id: string) {
  const row = await f.db
    .prepare(
      "SELECT sealed_url,sealed_headers FROM source_remote WHERE source_id=?",
    )
    .bind(id)
    .first<any>();
  return {
    url: await unseal(
      f.env.DATA_ENCRYPTION_KEY,
      row.sealed_url,
      JSON.stringify(["source-url", id]),
    ),
    headers: row.sealed_headers
      ? JSON.parse(
          await unseal(
            f.env.DATA_ENCRYPTION_KEY,
            row.sealed_headers,
            JSON.stringify(["source-headers", id]),
          ),
        )
      : {},
  };
}

test("header contracts reject arbitrary, non-ASCII, control and oversized values without changing legacy omitted inputs", async (t) => {
  const f = await circleFixture(t);
  assert.equal("upstream_headers" in sourceCreateSchema.parse(input), false);
  assert.deepEqual(sourceUpstreamHeadersSchema.parse({}), {});
  for (const value of [
    null,
    { Cookie: "secret" },
    { Host: "internal.invalid" },
    { "X-Forwarded-For": "127.0.0.1" },
    { authorization: "secret" },
    { Authorization: "secret\r\nHost: internal.invalid" },
    { Accept: "中" },
    { Accept: "\u0000" },
    { Accept: "" },
    { Accept: "  " },
    { "User-Agent": "a".repeat(257) },
    { Accept: "a".repeat(513) },
    { Authorization: "a".repeat(2049) },
  ]) {
    assert.equal(
      sourceUpstreamSchema.safeParse({ url, upstream_headers: value }).success,
      false,
    );
    assert.equal(
      sourceImportSettingsSchema.safeParse({
        input_format: "auto",
        upstream_headers: value,
      }).success,
      false,
    );
    const r = await requestAfterSourceInterval(f, "/sources", "alice", "POST", {
      ...input,
      upstream_headers: value,
    });
    assert.equal(r.status, 400);
    assert.ok(!(await r.text()).includes("secret"));
  }
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) n FROM sources").first("n"),
    0,
  );
});

test("creation seals upstream values and only sends explicit settings to the trusted fetcher, never service auth or cookies", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f),
    s = await create(f);
  assert.deepEqual(s.remote!.header_names, [
    "Accept",
    "Authorization",
    "User-Agent",
  ]);
  for (const table of [
    "source_remote",
    "source_sync_jobs",
    "operation_receipts",
    "audit_events",
  ]) {
    const rows = await f.db.prepare(`SELECT * FROM ${table}`).all();
    assert.ok(!JSON.stringify(rows.results).includes(headers.Authorization));
    assert.ok(!JSON.stringify(rows.results).includes(headers["User-Agent"]));
  }
  assert.deepEqual((await stored(f, s.id)).headers, headers);
  await sync(f, s);
  assert.deepEqual(state.calls, [{ url, upstream_headers: headers }]);
  const safe = JSON.stringify(await current(f, s.id));
  assert.ok(!safe.includes(headers.Authorization));
  assert.ok(!safe.includes(headers.Accept));
  const other = await create(f, { ...input, url: url + "-other" });
  await sync(f, other);
  assert.deepEqual(state.calls.at(-1), { url: url + "-other" });
  const row = await f.db
    .prepare("SELECT sealed_headers FROM source_remote WHERE source_id=?")
    .bind(s.id)
    .first<any>();
  await assert.rejects(() =>
    unseal(
      f.env.DATA_ENCRYPTION_KEY,
      row.sealed_headers,
      JSON.stringify(["source-headers", other.id]),
    ),
  );
});

test("settings omission keeps values, replace overwrites the whole set and empty headers clear without fetching or changing nodes", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f);
  let s = await sync(f, await create(f));
  const snapshot = s.snapshot_id;
  assert.equal((await save(f, s, {})).status, 200);
  s = await current(f, s.id);
  assert.deepEqual((await stored(f, s.id)).headers, headers);
  assert.equal(
    (
      await save(f, s, {
        upstream_headers: { Authorization: "Bearer synthetic-next" },
      })
    ).status,
    200,
  );
  s = await current(f, s.id);
  assert.deepEqual(s.remote!.header_names, ["Authorization"]);
  assert.deepEqual((await stored(f, s.id)).headers, {
    Authorization: "Bearer synthetic-next",
  });
  assert.equal(state.calls.length, 1);
  assert.equal(s.snapshot_id, snapshot);
  assert.equal((await refresh(f, s)).status, 200);
  s = await current(f, s.id);
  assert.deepEqual(state.calls.at(-1).upstream_headers, {
    Authorization: "Bearer synthetic-next",
  });
  assert.equal((await save(f, s, { upstream_headers: {} })).status, 200);
  s = await current(f, s.id);
  assert.deepEqual(s.remote!.header_names, []);
  assert.deepEqual((await stored(f, s.id)).headers, {});
  assert.equal((await refresh(f, s)).status, 200);
  assert.equal("upstream_headers" in state.calls.at(-1), false);
});

test("cross-origin URL replacement requires explicit headers and failed replacements preserve old URL, values and nodes", async (t) => {
  const f = await circleFixture(t),
    state = bridge(t, f);
  let s = await sync(f, await create(f));
  const original = await stored(f, s.id),
    snapshot = s.snapshot_id,
    newURL = "https://other.example.invalid/sub";
  const blocked = await refresh(f, s, { url: newURL });
  assert.equal(blocked.status, 400);
  assert.equal(
    (await blocked.json()).error.code,
    "source_headers_origin_changed",
  );
  assert.equal(state.calls.length, 1);
  assert.deepEqual(await stored(f, s.id), original);
  state.fail = true;
  assert.equal(
    (
      await refresh(f, s, {
        url: newURL,
        upstream_headers: { Authorization: "Bearer synthetic-new-origin" },
      })
    ).status,
    503,
  );
  assert.deepEqual(await stored(f, s.id), original);
  assert.equal((await current(f, s.id)).snapshot_id, snapshot);
  state.fail = false;
  assert.equal(
    (await refresh(f, s, { url: newURL, upstream_headers: {} })).status,
    200,
  );
  s = await current(f, s.id);
  assert.deepEqual(await stored(f, s.id), { url: newURL, headers: {} });
  assert.deepEqual(s.remote!.header_names, []);
  assert.equal("upstream_headers" in state.calls.at(-1), false);
  for (const job of (
    await f.db
      .prepare("SELECT * FROM source_sync_jobs WHERE source_id=?")
      .bind(s.id)
      .all<any>()
  ).results) {
    assert.equal(job.authorization_sealed, null);
    assert.equal(job.replacement_sealed, null);
    assert.equal(job.replacement_headers_sealed, null);
  }
});

test("HTTP account credentials share strict historical IP budgets across URL paths and owners while different origins remain separate", async (t) => {
  const f = await circleFixture(t),
    policy = { enabled: true, max_unique_ips: 1, window_seconds: 21600 };
  const a = await create(f, {
    ...input,
    upstream_headers: headers,
    distribution: policy,
  });
  await new DistributionAdmission(f.env).reserve(
    await principal(f),
    [{ id: a.id, revision: 1 }],
    "198.51.100.22",
  );
  const b = await create(f, {
      ...input,
      url: url + "-b",
      upstream_headers: { Authorization: "bearer   synthetic-http-account" },
    }),
    c = await create(
      f,
      { ...input, url: url + "-c", upstream_headers: headers },
      "bob",
    ),
    d = await create(f, {
      ...input,
      url: "https://other.example.invalid/sub",
      upstream_headers: headers,
    });
  for (const [s, who] of [
    [a, "alice"],
    [b, "alice"],
    [c, "bob"],
  ] as const) {
    const status = await (
      await requestAfterSourceInterval(f, `/sources/${s.id}/distribution`, who)
    ).json();
    assert.equal(status.effective_policy.max_unique_ips, 1);
    assert.equal(status.effective_policy.enabled, true);
    assert.equal(status.active_ip_count, 1);
    if (who === "bob") assert.ok(!JSON.stringify(status).includes(a.id));
  }
  const separate = await (
    await requestAfterSourceInterval(
      f,
      `/sources/${d.id}/distribution`,
      "alice",
    )
  ).json();
  assert.equal(separate.effective_policy.enabled, false);
  assert.equal(separate.active_ip_count, 0);
  assert.equal((await save(f, b, { upstream_headers: {} })).status, 200);
  const kept = await (
    await requestAfterSourceInterval(
      f,
      `/sources/${b.id}/distribution`,
      "alice",
    )
  ).json();
  assert.equal(kept.active_ip_count, 1);
  assert.equal(kept.effective_policy.max_unique_ips, 1);
  assert.ok(
    !JSON.stringify(
      (await f.db.prepare("SELECT * FROM source_limit_identities").all())
        .results,
    ).includes("synthetic-http-account"),
  );
});

test("a scoped key cannot attach another local HTTP account without policy scope and all affected IDs", async (t) => {
  const f = await circleFixture(t),
    a = await create(f),
    b = await create(f, { ...input, url: url + "-separate" });
  const keys = await Promise.all(
    [
      ["sources:write"],
      ["sources:write"],
      ["sources:write", "sources:policy"],
    ].map((scopes, i) =>
      f.createKey("alice", scopes, {
        ...f.policy,
        sources: {
          existing_ids: i === 0 ? [b.id] : [a.id, b.id],
          allow_create: false,
        },
      }),
    ),
  );
  for (const key of keys.slice(0, 2))
    assert.equal(
      (await save(f, b, { upstream_headers: headers }, key.token)).status,
      403,
    );
  assert.deepEqual((await stored(f, b.id)).headers, {});
  assert.equal((await current(f, b.id)).revision, 1);
  assert.equal(
    (await save(f, b, { upstream_headers: headers }, keys[2].token)).status,
    200,
  );
  const ga = await (
      await requestAfterSourceInterval(
        f,
        `/sources/${a.id}/distribution`,
        "alice",
      )
    ).json(),
    gb = await (
      await requestAfterSourceInterval(
        f,
        `/sources/${b.id}/distribution`,
        "alice",
      )
    ).json();
  assert.equal(ga.id, gb.id);
});

test("header changes cancel in-flight URL/header replacements, discard task secrets and prevent stale output", async (t) => {
  const f = await circleFixture(t);
  bridge(t, f);
  let s = await sync(f, await create(f));
  const before = await stored(f, s.id),
    snapshot = s.snapshot_id;
  const fetcher = new SourceFetcher(f.env);
  fetcher.fetch = async (_url, sent) => {
    assert.equal(sent!.Authorization, "Bearer synthetic-inflight");
    const job = await f.db
      .prepare(
        "SELECT replacement_headers_sealed FROM source_sync_jobs WHERE source_id=? AND state='running'",
      )
      .bind(s.id)
      .first<any>();
    assert.ok(
      job.replacement_headers_sealed &&
        !job.replacement_headers_sealed.includes("synthetic-inflight"),
    );
    assert.equal(
      (
        await save(f, s, {
          upstream_headers: { Authorization: "Bearer synthetic-authoritative" },
        })
      ).status,
      200,
    );
    return uri;
  };
  await assert.rejects(
    async () =>
      refreshAfterInterval(
        new SourceService(f.env, await principal(f), fetcher),
        s.id,
        s.revision,
        url + "-replace",
        { Authorization: "Bearer synthetic-inflight" },
      ),
    { code: "revision_conflict" },
  );
  const after = await current(f, s.id);
  assert.equal(after.snapshot_id, snapshot);
  assert.equal((await stored(f, s.id)).url, before.url);
  assert.equal(
    (await stored(f, s.id)).headers.Authorization,
    "Bearer synthetic-authoritative",
  );
  const job = await f.db
    .prepare("SELECT * FROM source_sync_jobs WHERE id=?")
    .bind(after.remote!.sync!.id)
    .first<any>();
  assert.equal(job.state, "cancelled");
  assert.equal(job.replacement_headers_sealed, null);
});

test("0040 preserves populated remote data and tasks while adding empty header metadata", async (t) => {
  const f = await circleFixture(t),
    s = await create(f, { ...input });
  const before = await current(f, s.id);
  for (const sql of [
    "ALTER TABLE source_remote DROP COLUMN sealed_headers",
    "ALTER TABLE source_remote DROP COLUMN header_names",
    "ALTER TABLE source_sync_jobs DROP COLUMN replacement_headers_sealed",
  ])
    await f.db.prepare(sql).run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0040_source_upstream_headers.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(migrationStatements(migration).map((s) => f.db.prepare(s)));
  assert.deepEqual(await current(f, s.id), before);
  assert.equal(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,
    0,
  );
});

test("a policy scope or affected resource removed after header preparation cannot merge budgets or save credentials", async (t) => {
  for (const change of ["scope", "resources"]) {
    const f = await circleFixture(t),
      a = await create(f),
      b = await create(f, { ...input, url: url + "-" + change });
    const policy = {
        ...f.policy,
        sources: { existing_ids: [a.id, b.id], allow_create: false },
      },
      key = await f.createKey(
        "alice",
        ["sources:write", "sources:policy"],
        policy,
      );
    const p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "key",
      hash: await digest(key.token),
      key_id: key.key.id,
      created_at: 0,
      scopes: ["sources:write", "sources:policy"],
      policy: {
        ...policy,
        subscriptions: { existing_ids: [], allow_create: false },
        machines: { existing_ids: [], allow_create: false },
        recipes: { existing_ids: [], allow_create: false },
      },
    };
    const service = new SourceService(f.env, p),
      original = service.repo.importSettings.bind(service.repo);
    service.repo.importSettings = async (...args) => {
      if (change === "scope")
        await f.db
          .prepare(
            "UPDATE api_keys SET scopes='[\"sources:write\"]' WHERE id=?",
          )
          .bind(key.key.id)
          .run();
      else
        await f.db
          .prepare(
            "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.sources.existing_ids',json(?)) WHERE id=?",
          )
          .bind(JSON.stringify([b.id]), key.key.id)
          .run();
      return original(...args);
    };
    await assert.rejects(
      () =>
        service.importSettings(b.id, b.revision, {
          input_format: "auto",
          upstream_headers: headers,
        }),
      { code: "revision_conflict" },
    );
    assert.equal((await current(f, b.id)).revision, b.revision);
    assert.deepEqual((await stored(f, b.id)).headers, {});
    assert.equal(
      await f.db
        .prepare("SELECT COUNT(*) n FROM source_limit_groups WHERE owner_id=?")
        .bind(f.ids.alice)
        .first("n"),
      2,
    );
    assert.equal(
      await f.db
        .prepare("SELECT state FROM source_sync_jobs WHERE id=?")
        .bind(b.remote!.sync!.id)
        .first("state"),
      "queued",
    );
  }
});
