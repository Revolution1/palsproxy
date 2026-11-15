import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { SubscriptionGenerationService } from "../src/services/subscription-generation.ts";
import {
  subscriptionConfigurationSchema,
  subscriptionFullConfigurationSchema,
} from "@palsproxy/contracts";

test("Surge formal lifecycle preserves populated migration, preview privacy, downloads, key scopes and revocation", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const sourceResponse = await f.request("/sources", "alice", "POST", {
    name: "Surge source",
    kind: "manual",
    nodes: [
      {
        name: "Surge node",
        protocol: "ss",
        server: "surge-target.invalid",
        port: 443,
        password: "surge-private-secret",
        cipher: "aes-128-gcm",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201, await sourceResponse.clone().text());
  const source = await sourceResponse.json();
  const input = {
    name: "Surge subscription",
    target: "surge",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const created = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(created.status, 201, await created.clone().text());
  const sub = await created.json(),
    path = `/subscriptions/${sub.id}`;
  const previewResponse = await f.request(
    path + "/configuration-preview",
    "alice",
    "POST",
    {},
  );
  assert.equal(
    previewResponse.status,
    200,
    await previewResponse.clone().text(),
  );
  const preview = subscriptionConfigurationSchema.parse(
    await previewResponse.json(),
  );
  assert.equal(preview.format, "conf");
  assert(!JSON.stringify(preview).includes("surge-private-secret"));
  assert(!JSON.stringify(preview).includes("surge-target.invalid"));
  const link = await (await f.request(path + "/link", "alice")).json();
  const download = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(download.status, 200, await download.clone().text());
  assert.match(download.headers.get("content-type")!, /text\/plain/);
  assert.match(download.headers.get("content-disposition")!, /palsproxy.conf/);
  assert.match(download.headers.get("cache-control")!, /no-store/);
  const downloaded = await download.text();
  assert.match(downloaded, /password=surge-private-secret/);
  assert.equal(downloaded.split("\n")[0], `#!MANAGED-CONFIG ${link.url} interval=43200 strict=true`);
  const named = await f.request(
    path + "/links",
    "alice",
    "POST",
    { label: "Second device" },
    { "If-Match": '"1"' },
  );
  assert.equal(named.status, 201, await named.clone().text());
  await new SubscriptionGenerationService(f.env).runPending();
  const tables = [
    "subscriptions",
    "subscription_links",
    "subscription_history",
    "subscription_generation_state",
    "subscription_generations",
    "subscription_generation_requests",
  ];
  const before = await Promise.all(
    tables.map((table) => f.db.prepare(`SELECT * FROM ${table}`).all()),
  );
  assert(before[1]!.results.length);
  assert(before[2]!.results.length);
  const content = await f.db
    .prepare("SELECT bytes FROM usage_content_totals")
    .first("bytes");
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0122_surge_subscription_target.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(migration).map((sql) => f.db.prepare(sql)),
  );
  for (let i = 0; i < tables.length; i++)
    assert.deepEqual(
      (await f.db.prepare(`SELECT * FROM ${tables[i]}`).all()).results,
      before[i]!.results,
      tables[i],
    );
  assert.equal(
    await f.db.prepare("SELECT bytes FROM usage_content_totals").first("bytes"),
    content,
  );
  assert.deepEqual(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results,
    [],
  );
  const policy = {
      ...f.policy,
      subscriptions: { existing_ids: [sub.id], allow_create: false },
    },
    reader = await f.createKey("alice", ["subscriptions:read"], policy),
    secret = await f.createKey("alice", ["subscriptions:links"], policy);
  assert.equal(
    (await f.request(path + "/configuration", reader.token, "POST", {})).status,
    403,
  );
  assert.equal(
    (await f.request(path + "/configuration", "bob", "POST", {})).status,
    404,
  );
  const full = await f.request(
    path + "/configuration",
    secret.token,
    "POST",
    {},
  );
  assert.equal(full.status, 200, await full.clone().text());
  assert.equal(
    subscriptionFullConfigurationSchema.parse(await full.json()).format,
    "conf",
  );
  const current = await (await f.request(path, "alice")).json();
  const paused = await f.request(
    path + "/status",
    "alice",
    "PUT",
    { status: "paused" },
    { "If-Match": `"${current.revision}"` },
  );
  assert.equal(paused.status, 200, await paused.clone().text());
  assert.notEqual(
    (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
    200,
  );
  await assert.rejects(
    f.db
      .prepare("UPDATE subscriptions SET target='invalid' WHERE id=?")
      .bind(sub.id)
      .run(),
  );
});
