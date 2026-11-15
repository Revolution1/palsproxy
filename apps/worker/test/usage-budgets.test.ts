import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { UsageBudgetRepository } from "../src/repositories/usage-budgets.ts";
import { AppError } from "../src/services/errors.ts";

test("usage admission is atomic, independent by metric and obeys current reduced budgets", async (t) => {
  const f = await circleFixture(t, {runtime:true});
  const repo = new UsageBudgetRepository(f.db);
  await f.db.prepare("UPDATE usage_policy SET daily_fetches=3,daily_scripts=1").run();
  const attempts = await Promise.allSettled(Array.from({length:12},()=>repo.admit("fetches")));
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,3);
  for(const r of attempts) if(r.status==='rejected') {
    assert.ok(r.reason instanceof AppError);
    assert.equal(r.reason.code,"usage_budget_exceeded");
  }
  assert.equal(await repo.admit("scripts"),1);
  await f.db.prepare("UPDATE usage_policy SET daily_fetches=1").run();
  await assert.rejects(repo.admit("fetches"), {code:"usage_budget_exceeded"});
  await f.db.prepare("UPDATE usage_policy SET daily_fetches=4").run();
  assert.equal(await repo.admit("fetches"),4);
  // Historical buckets neither consume today's allowance nor lose their recorded usage.
  await f.db.prepare("UPDATE usage_daily SET day=day-1 WHERE metric='fetches'").run();
  assert.equal(await repo.admit("fetches"),1);
  const rows = await f.db.prepare("SELECT admitted FROM usage_daily WHERE metric='fetches' ORDER BY day").all();
  assert.deepEqual(rows.results.map(r=>r.admitted),[4,1]);
});

test("shared script compiler counts failures and blocks the runner after budget exhaustion", async (t) => {
  const { compileStoredRecipe } = await import("../src/services/recipe-compiler.ts");
  const f = await circleFixture(t);
  await f.db.prepare("UPDATE usage_policy SET daily_scripts=1").run();
  let calls=0;
  f.env.RECIPE_RUNNER=async()=>{ calls++; throw new Error("synthetic runner failure"); };
  const script={kind:"script" as const,language:"javascript" as const,source:"export default () => ({})"};
  await assert.rejects(compileStoredRecipe(f.env,script,[]),/synthetic runner failure/);
  await assert.rejects(compileStoredRecipe(f.env,script,[]),{code:"usage_budget_exceeded"});
  assert.equal(calls,1);
});

test("source synchronization shares fetch budget and never calls upstream after exhaustion", async (t) => {
  const {SourceService}=await import("../src/services/sources.ts");
  const f=await circleFixture(t);
  await f.db.prepare("UPDATE usage_policy SET daily_fetches=1").run();
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({error:"source_http_error"},{status:503});});
  for(let i=0;i<2;i++) {
    const r=await f.request("/sources","alice","POST",{name:"Budget "+i,kind:"subscription_url",url:"https://upstream.example.invalid/sub/"+i});
    assert.equal(r.status,201,await r.clone().text());
    const source=await r.json();
    await assert.rejects(SourceService.runSyncJob(f.env,source.remote.sync.id),{code:i===0?"source_http_error":"usage_budget_exceeded"});
    const current=await (await f.request("/sources/"+source.id,"alice")).json();
    assert.equal(current.remote.sync.error_code,i===0?"source_http_error":"usage_budget_exceeded");
  }
  assert.equal(calls,1);
});

test("resource quotas guard concurrent creates, retain existing resources and allow idempotent recovery", async (t) => {
  const f=await circleFixture(t,{runtime:true});
  await f.db.prepare("UPDATE usage_policy SET sources_per_member=1,subscriptions_per_member=1").run();
  const input={name:"Only source",kind:"manual",nodes:[{name:"Node",protocol:"ss",server:"edge.example.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic-password"}]};
  const headers={"Idempotency-Key":crypto.randomUUID()};
  const first=await f.request("/sources","alice","POST",input,headers);
  assert.equal(first.status,201,await first.clone().text());
  const source=await first.json();
  assert.equal((await f.request("/sources","alice","POST",input,headers)).status,201);
  const blocked=await f.request("/sources","alice","POST",{...input,name:"Over limit"});
  assert.equal(blocked.status,409);
  assert.equal((await blocked.json()).error.code,"usage_resource_limit");
  assert.equal((await f.request("/sources/"+source.id,"alice")).status,200);
  const sub={name:"Daily",target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]};
  const responses=await Promise.all(Array.from({length:3},(_,i)=>f.request("/subscriptions","alice","POST",{...sub,name:"Daily "+i})));
  assert.equal(responses.filter(r=>r.status===201).length,1);
  for(const response of responses) if(response.status!==201) {
    assert.equal(response.status,409,await response.clone().text());
    assert.equal((await response.json()).error.code,"usage_resource_limit");
  }
  const rows=await f.db.prepare("SELECT COUNT(*) AS count FROM subscriptions WHERE owner_id=?").bind(f.ids.alice).first();
  assert.equal(rows!.count,1);
});

test("build leases and their daily charges are admitted atomically across schedulers", async (t) => {
  const {SubscriptionGenerationRepository}=await import("../src/repositories/subscription-generations.ts");
  const f=await circleFixture(t,{runtime:true});
  const source=await (await f.request("/sources","alice","POST",{name:"Build input",kind:"manual",nodes:[{name:"Node",protocol:"ss",server:"edge.example.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic"}]})).json();
  for(let i=0;i<4;i++) assert.equal((await f.request("/subscriptions","alice","POST",{name:"Build "+i,target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]})).status,201);
  const repo=new SubscriptionGenerationRepository(f.db);
  await repo.initialize();
  await f.db.prepare("UPDATE usage_policy SET concurrent_builds=2,daily_builds=3").run();
  const claims=(await Promise.all(Array.from({length:4},()=>repo.claim(5)))).flat();
  assert.equal(claims.length,2);
  assert.equal(new Set(claims.map(c=>c.subscription_id)).size,2);
  const count=async()=> (await f.db.prepare("SELECT admitted FROM usage_daily WHERE metric='builds'").first())!.admitted;
  assert.equal(await count(),2);
  assert.equal((await repo.claim()).length,0);
  await repo.discard(claims[0]);
  assert.equal((await repo.claim()).length,1);
  assert.equal(await count(),3);
  for(const p of claims) await repo.discard(p);
  assert.equal((await repo.claim()).length,0);
  assert.equal(await count(),3);
});

test("source fetch interval is shared by new jobs and expired lease recovery", async(t)=>{
  const {SourceRepository}=await import("../src/repositories/sources.ts");
  const f=await circleFixture(t);
  const response=await f.request("/sources","alice","POST",{name:"Interval",kind:"subscription_url",url:"https://upstream.example.invalid/sub"});
  assert.equal(response.status,201);
  const source=await response.json();
  const repo=new SourceRepository(f.db);
  const job=await repo.claim(source.remote.sync.id);
  assert.ok(job);
  await f.db.prepare("UPDATE source_sync_jobs SET lease_until=0 WHERE id=?").bind(job.id).run();
  assert.equal(await repo.claim(job.id),null);
  await f.db.prepare("UPDATE source_fetch_attempts SET attempted_at=attempted_at-3600 WHERE source_id=?").bind(source.id).run();
  const recovered=await repo.claim(job.id);
  assert.ok(recovered);
  assert.notEqual(recovered.lease_token,job.lease_token);
  assert.equal(recovered.attempts,2);
  assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM source_fetch_attempts WHERE source_id=?").bind(source.id).first())!.n,1);
});

test("request budget rejects business traffic while authentication and governance remain available", async(t)=>{
  const f=await circleFixture(t,{runtime:true});
  await f.db.prepare("DELETE FROM usage_daily WHERE metric='requests'").run();
  await f.db.prepare("UPDATE usage_policy SET daily_requests=1").run();
  assert.equal((await f.request("/members","alice")).status,200);
  const blocked=await f.request("/members","alice");
  assert.equal(blocked.status,429);
  assert.equal((await blocked.json()).error.code,"usage_budget_exceeded");
  assert.ok(Number(blocked.headers.get("retry-after"))>0);
  assert.equal((await f.request("/admin/access","owner")).status,200);
  assert.equal((await f.request("/admin/access","alice")).status,403);
  assert.equal((await f.request("/members","invalid-token")).status,401);
  assert.equal((await f.db.prepare("SELECT admitted FROM usage_daily WHERE metric='requests'").first())!.admitted,1);
});

test("content budget measures stored bytes and rejects growth atomically without blocking shrinkage", async(t)=>{
  const f=await circleFixture(t,{runtime:true});
  await f.db.prepare("UPDATE usage_policy SET content_bytes=1048576").run();
  const source=await (await f.request("/sources","alice","POST",{name:"Storage",kind:"manual",nodes:[{name:"Node",protocol:"ss",server:"edge.example.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic"}]})).json();
  const before=await f.db.prepare("SELECT bytes FROM usage_content_totals").first();
  await assert.rejects(f.db.prepare("INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(?,?,'large'||?, '[]','2026-11-06')").bind(crypto.randomUUID(),source.id,'x'.repeat(1048576)).run(),/usage_content_limit/);
  assert.deepEqual(await f.db.prepare("SELECT bytes FROM usage_content_totals").first(),before);
  // Exact byte measurement, not JavaScript string length; replacing cannot bypass the guard.
  await f.db.prepare("UPDATE source_snapshots SET sealed_nodes='测' WHERE source_id=?").bind(source.id).run();
  assert.equal((await f.db.prepare("SELECT bytes FROM usage_content_totals").first())!.bytes,3);
});
