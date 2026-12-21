import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { beforeSubscriptionTargets, migrationStatements } from "./fixtures/migration-statements.ts";
import { SubscriptionGenerationService } from "../src/services/subscription-generation.ts";
import {
  subscriptionConfigurationSchema,
  subscriptionFilename,
  subscriptionFullConfigurationSchema,
} from "@palsproxy/contracts";

test("subscription import titles and downloaded filenames use the same extensionless label", () => {
  assert.equal(subscriptionFilename("游戏.YAML"), "游戏");
  assert.equal(subscriptionFilename("游戏.YAML", "json"), "游戏.json");
  assert.equal(subscriptionFilename("游戏", "yaml"), "游戏.yaml");
  assert.equal(subscriptionFilename("office.eu"), "office.eu");
});

test("Surge formal lifecycle preserves populated migration, preview privacy, downloads, current key access and revocation", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const uuid = crypto.randomUUID();
  const publicKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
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
      {
        name: "Vision",
        protocol: "vless",
        server: "vision.invalid",
        port: 443,
        password: uuid,
        security: "reality",
        sni: "tls.invalid",
        reality_public_key: publicKey,
        reality_short_id: "1234abcd",
        flow: "xtls-rprx-vision",
      },
    ],
  });
  assert.equal(sourceResponse.status, 201, await sourceResponse.clone().text());
  const source = await sourceResponse.json();
  const input = {
    name: "我的订阅 · 游戏",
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
  const specific = preview.conf.split("[Rule]\n")[1]!.split("\n")
    .filter(line => line && !line.startsWith("FINAL,") && !line.startsWith("#"));
  assert(specific.some(line => line.startsWith("DOMAIN-SUFFIX,cloudcode-pa.googleapis.com,")));
  assert.deepEqual(preview.routing, { nodes: 2, groups: 7, specific_rules: specific.length });
  assert.deepEqual(preview.incompatible, []);
  for (const secret of [uuid, publicKey, "1234abcd", "vision.invalid", "tls.invalid"])
    assert(!JSON.stringify(preview).includes(secret));
  assert(!JSON.stringify(preview).includes("surge-private-secret"));
  assert(!JSON.stringify(preview).includes("surge-target.invalid"));
  const link = await (await f.request(path + "/link", "alice")).json();
  const download = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(download.status, 200, await download.clone().text());
  assert.match(download.headers.get("content-type")!, /text\/plain/);
  assert.equal(download.headers.get("content-disposition"),
    "attachment; filename=PalsProxy; filename*=UTF-8''" + encodeURIComponent("我的订阅 · 游戏"));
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
  // Recreate the schema that preceded the target table rebuild.
  const restoreSchema = await beforeSubscriptionTargets(f.db);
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
  await restoreSchema();
  assert.equal(
    await f.db.prepare("SELECT bytes FROM usage_content_totals").first("bytes"),
    content,
  );
  assert.deepEqual(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results,
    [],
  );
  const outsider = await f.createKey("bob"),
    secret = await f.createKey("alice");
  assert.equal(
    (await f.request(path + "/configuration", outsider.token, "POST", {})).status,
    404,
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
  const jsonPreview = await f.request(path + "/configuration-preview", "alice", "POST", { target: "sing-box" });
  assert.equal(jsonPreview.status, 200);
  assert.equal(subscriptionConfigurationSchema.parse(await jsonPreview.json()).format, "json");
  const yamlExport = await f.request(path + "/configuration", secret.token, "POST", { target: "clash-meta" });
  assert.equal(yamlExport.status, 200);
  assert.equal(subscriptionFullConfigurationSchema.parse(await yamlExport.json()).format, "yaml");
  for (const target of ["clash-meta", "sing-box", "surge", "surge-mac"]) {
    const response = await f.dispatch(`${link.url}?target=${target}`, { method: "GET", headers: {} });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("content-disposition"),
      `attachment; filename=PalsProxy; filename*=UTF-8''${encodeURIComponent(input.name)}`);
    const content = await response.text();
    if (target === "sing-box") assert.ok(JSON.parse(content).outbounds);
    if (target === "surge" || target === "surge-mac") {
      assert.ok(content.startsWith(`#!MANAGED-CONFIG ${link.url}?target=${target} `));
      assert.ok(content.includes("= vless, vision.invalid, 443, username=" + uuid));
      assert.ok(content.includes("flow=xtls-rprx-vision, reality-public-key=" + publicKey + ", reality-short-id=1234abcd"));
    }
  }
  assert.equal((await f.dispatch(`${link.url}?target=unknown`, { method: "GET", headers: {} })).status, 400);
  assert.equal(
    (await f.request(`/api-keys/${secret.key.id}/revoke`, "alice", "POST", {})).status,
    200,
  );
  assert.equal(
    (await f.request(path + "/configuration", secret.token, "POST", {})).status,
    401,
  );
  assert.equal((await f.dispatch(link.url, { method: "GET", headers: {} })).status, 200);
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
