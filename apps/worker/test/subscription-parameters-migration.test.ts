import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";

test("parameter migration preserves populated subscriptions, links and omitted bindings", async (t) => {
  const f=await circleFixture(t,{runtime:true});
  const source=await (await f.request("/sources","alice","POST",{name:"Existing source",kind:"manual",nodes:[{name:"Existing node",protocol:"ss",server:"example.invalid",port:443,password:"synthetic",cipher:"aes-128-gcm"}]})).json();
  const created=await f.request("/subscriptions","alice","POST",{name:"Before migration",target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});
  assert.equal(created.status,201,await created.clone().text());
  const before=await created.json();
  const path=`/subscriptions/${before.id}`;
  const link=await (await f.request(path+"/link","alice")).json();
  for(const kind of ["template","script"]) await f.db.prepare(`ALTER TABLE subscriptions DROP COLUMN ${kind}_params`).run();
  const migration=await readFile(new URL("../../../packages/database/migrations/0052_subscription_parameters.sql",import.meta.url),"utf8");
  for(const statement of migrationStatements(migration)) await f.db.prepare(statement).run();
  assert.deepEqual(await (await f.request(path,"alice")).json(),before);
  assert.equal((await f.dispatch(link.url,{method:"GET",headers:{}})).status,200);
  await assert.rejects(f.db.prepare("UPDATE subscriptions SET script_params='{}' WHERE id=?").bind(before.id).run());
});
