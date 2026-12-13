import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SubscriptionGenerationService } from "../src/services/subscription-generation.ts";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import {
  subscriptionSchema,
  subscriptionConfigurationSchema,
  subscriptionFullConfigurationSchema,
} from "@palsproxy/contracts";

async function setup(t: any, scriptExecution = false) {
  const f = await circleFixture(t, { runtime: true, scriptExecution });
  const response = await f.request("/sources", "alice", "POST", {
    name: "Target source",
    kind: "manual",
    nodes: [
      {
        name: "Target node",
        protocol: "ss",
        server: "target.invalid",
        port: 443,
        password: "sing-box-secret",
        cipher: "aes-128-gcm",
      },
    ],
  });
  assert.equal(response.status, 201, await response.clone().text());
  const source = await response.json();
  const input = {
    name: "sing-box subscription",
    target: "sing-box",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  return { ...f, input };
}

test("sing-box formal API creates JSON links, previews safely and preserves key/revocation boundaries", async (t) => {
  const f = await setup(t);
  const created = await f.request("/subscriptions", "alice", "POST", f.input);
  assert.equal(created.status, 201, await created.clone().text());
  const sub = subscriptionSchema.parse(await created.json()),
    path = `/subscriptions/${sub.id}`;
  assert.equal(sub.target, "sing-box");
  const preview = await f.request(
    path + "/configuration-preview",
    "alice",
    "POST",
    {},
  );
  assert.equal(preview.status, 200, await preview.clone().text());
  const redacted = subscriptionConfigurationSchema.parse(await preview.json());
  assert.equal(redacted.format, "json");
  assert(!JSON.stringify(redacted).includes("sing-box-secret"));
  assert(!JSON.stringify(redacted).includes("target.invalid"));
  const link = await (await f.request(path + "/link", "alice")).json();
  const download = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(download.status, 200, await download.clone().text());
  assert.match(download.headers.get("Content-Type")!, /application\/json/);
  assert.match(download.headers.get("Content-Disposition")!, /filename\*=UTF-8''sing-box%20subscription$/);
  assert.match(download.headers.get("Cache-Control")!, /no-store/);
  const config = await download.json();
  assert.equal(
    config.outbounds.find((n: any) => n.type === "shadowsocks").password,
    "sing-box-secret",
  );
  const outsider = await f.createKey("bob");
  const secret = await f.createKey("alice");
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
    "json",
  );
  assert.equal(
    (await f.request(`/api-keys/${secret.key.id}/revoke`, "alice", "POST", {})).status,
    200,
  );
  assert.equal(
    (await f.request(path + "/configuration", secret.token, "POST", {})).status,
    401,
  );
  const updated = await f.request(
    path,
    "alice",
    "PUT",
    { ...f.input, target: "clash-meta" },
    { "If-Match": '"1"' },
  );
  assert.equal(updated.status, 200, await updated.clone().text());
  const yaml = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(yaml.status, 200);
  assert.match(yaml.headers.get("Content-Type")!, /yaml/);
  assert.match(await yaml.text(), /proxies:/);
  const paused = await f.request(
    path + "/status",
    "alice",
    "PUT",
    { status: "paused" },
    { "If-Match": '"2"' },
  );
  assert.equal(paused.status, 200, await paused.clone().text());
  assert.notEqual(
    (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
    200,
  );
});

test("subscription target migration preserves populated CASCADE children, tasks and content accounting", async (t) => {
  const f = await setup(t);
  const created = await f.request("/subscriptions", "alice", "POST", {
    ...f.input,
    target: "clash-meta",
  });
  assert.equal(created.status, 201, await created.clone().text());
  const sub = await created.json(),
    path = `/subscriptions/${sub.id}`;
  const link = await (await f.request(path + "/link", "alice")).json();
  const response = await f.request(path + "/links", "alice", "POST", {
    label: "Second device",
  }, {"If-Match": '"1"'});
  assert.equal(response.status, 201, await response.clone().text());
  const current = await (await f.request(path,"alice")).json();
  const requested = await f.request(
    path + "/generation-requests",
    "alice",
    "POST",
    {},
    {"If-Match": `"${current.revision}"`},
  );
  assert.equal(requested.status, 202, await requested.clone().text());
  await new SubscriptionGenerationService(f.env).runRequested(sub.id);
  const tables = [
    "subscriptions",
    "subscription_links",
    "subscription_history",
    "subscription_generation_state",
    "subscription_generations",
    "subscription_generation_requests",
  ];
  // Rerunning the same rebuild exercises the exact populated-table path used during upgrade.
  // Recreate the schema that preceded the target table rebuild.
  await f.db.prepare("ALTER TABLE subscriptions DROP COLUMN routing").run();
  const before = await Promise.all(
    tables.map((table) => f.db.prepare(`SELECT * FROM ${table}`).all()),
  );
  assert(before[1].results.length > 0);
  assert(before[2].results.length > 0);
  assert(before[5].results.length > 0);
  const content = await f.db
    .prepare("SELECT bytes FROM usage_content_totals")
    .first("bytes");
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0119_subscription_targets.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(
    migrationStatements(migration).map((sql) => f.db.prepare(sql)),
  );
  for (let index = 0; index < tables.length; index++) {
    const after = await f.db.prepare(`SELECT * FROM ${tables[index]}`).all();
    assert.deepEqual(after.results, before[index].results, tables[index]);
  }
  const routingMigration = await readFile(new URL(
    "../../../packages/database/migrations/0142_smart_routing.sql", import.meta.url,
  ), "utf8");
  await f.db.batch(migrationStatements(routingMigration).map(sql => f.db.prepare(sql)));
  assert.equal(
    await f.db.prepare("SELECT bytes FROM usage_content_totals").first("bytes"),
    content,
  );
  assert.deepEqual(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results,
    [],
  );
  assert.equal(
    (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
    200,
  );
  await assert.rejects(
    f.db
      .prepare("UPDATE subscriptions SET target='invalid' WHERE id=?")
      .bind(sub.id)
      .run(),
  );
  await assert.rejects(
    f.db
      .prepare("UPDATE subscriptions SET template_version=1 WHERE id=?")
      .bind(sub.id)
      .run(),
  );
});

test("existing SDK v1 templates and isolated scripts produce equivalent sing-box groups and settings", async t => {
  const f=await setup(t,true);
  const template=JSON.parse(await readFile(new URL('../../../packages/subscriptions/examples/template.json',import.meta.url),'utf8'));
  const script='export default function(ctx) { return {sdk_version:"1",target:ctx.target,nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:"selected",name:"Selected",type:"select",members:ctx.nodes.map(n=>({kind:"node",ref:n.ref}))}],rules:[{type:"MATCH",policy:{kind:"group",id:"selected"}}]}; }';
  for (const kind of ["template","script"] as const) {
    const uploaded=await f.request('/recipes','alice','POST',{name:`Portable ${kind}`,bundle:{sdk_version:'1',target:'clash-meta',payload:kind==='template'?{kind,format:'json',source:JSON.stringify({...template,base:{'mixed-port':7899,'log-level':'silent'}})}:{kind,language:'javascript',source:script}}});
    assert.equal(uploaded.status,201,await uploaded.clone().text());
    const recipe=await uploaded.json();
    const created=await f.request('/subscriptions','alice','POST',{...f.input,[kind]:{recipe_id:recipe.id,version:1}});
    assert.equal(created.status,201,await created.clone().text());
    const sub=await created.json();
    const link=await(await f.request(`/subscriptions/${sub.id}/link`,'alice')).json();
    const result=await f.dispatch(link.url,{method:'GET',headers:{}});
    assert.equal(result.status,200,await result.clone().text());
    const config=await result.json();
    assert(config.outbounds.some((node:any)=>node.type==='shadowsocks'));
    if(kind==='template'){
      assert.equal(config.inbounds[0].listen_port,7899);
      assert.deepEqual(config.log,{disabled:true});
    } else assert.equal(config.route.final,'G-selected Selected');
    if(kind !== 'template') continue;
    await new SubscriptionGenerationService(f.env).runPending();
    const generation=await f.db.prepare('SELECT status FROM subscription_generation_state WHERE subscription_id=?').bind(sub.id).first('status');
    assert.equal(generation,'succeeded');
  }
});
