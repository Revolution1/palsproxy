import test from "node:test";
import assert from "node:assert/strict";
import { sourceCreateSchema } from "@palsproxy/contracts";
import { parseSubscription } from "@palsproxy/subscriptions/import";
import { circleFixture } from "./fixtures/circle.ts";
import {
  SourceFetcher,
  UpstreamHttpError,
} from "../src/adapters/source-fetch.ts";
import { SourceService } from "../src/services/sources.ts";
import { digest } from "../src/services/setup.ts";
import { shouldFallback } from "../src/services/refresh-route.ts";
import type { Bindings } from "../src/types.ts";
import { call } from "../src/egress/client.ts";
import { unchunk } from "../src/egress/https.ts";

test("chunked responses accept bounded trailers without folding them into content", () => {
  const parse = (end: string) => new TextDecoder().decode(
    unchunk(new TextEncoder().encode("3\r\nabc\r\n0\r\n" + end)),
  );
  assert.equal(parse("\r\n"), "abc");
  assert.equal(parse("Digest: example\r\nFoo: bar\r\n\r\n"), "abc");
  for (const end of ["Digest: partial\r\n", "\r\nextra", "X:" + "x".repeat(8192) + "\r\n\r\n"])
    assert.throws(() => parse(end), { code: "source_invalid_content" });
});

test("direct failure learns the route only with a committed snapshot, skips direct, then rotates and resets on URL replacement", async (t) => {
  const f = await circleFixture(t);
  let direct = 0;
  const attempts: string[] = [];
  let mode = "failed";
  const text = "trojan://fixture@node.example.invalid:443?security=tls#Fixture";
  f.env.REFRESH_EGRESS = {
    idFromName: () => 1,
    get: () => ({
      fetch: async (path: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        if (path.endsWith("/select") && mode === "offline") return Response.json(null);
        if (path.endsWith("/select"))
          return Response.json({
            id: body.previous ? "backup" : "primary",
            generation: "one",
          });
        attempts.push(body.id);
        if (mode === "failed" || (mode === "rotate" && body.id === "primary"))
          return Response.json({ error: "source_connection_interrupted" });
        if (mode === "limited")
          return Response.json({
            error: "source_http_429",
            status: 429,
            retryUntil: Math.ceil(Date.now() / 1000) + 60,
          });
        return Response.json({
          data: { ...parseSubscription(text), usage: null },
        });
      },
    }),
  } as unknown as Bindings["REFRESH_EGRESS"];
  const svc = new SourceService(
    f.env,
    {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 0,
    },
    new SourceFetcher(f.env, async (url) => {
      direct++;
      return mode === "offline" || String(url).endsWith("/new")
        ? new Response(text)
        : new Response(null, { status: 403 });
    }),
  );
  const source = await svc.create(
    sourceCreateSchema.parse({
      name: "Egress",
      kind: "subscription_url",
      url: "https://upstream.example.invalid/old",
    }),
    "refresh-egress-create",
  );
  const read = () => svc.get(source.id);
  const refresh = async (url?: string) =>
    svc.refresh(source.id, (await read()).revision, url);
  await assert.rejects(refresh(), { code: "source_connection_interrupted" });
  assert.equal((await read()).remote?.refresh_route, "direct");
  mode = "ok";
  await refresh();
  const cn = await read();
  assert.equal(cn.remote?.refresh_route, "cn");
  assert.equal(cn.nodes.length, 1);
  mode = "rotate";
  await refresh();
  assert.equal(direct, 2);
  assert.deepEqual(attempts, [
    "primary",
    "backup",
    "primary",
    "primary",
    "backup",
  ]);
  mode = "offline";
  await refresh();
  assert.equal(direct, 3);
  assert.equal((await read()).remote?.refresh_route, "cn");
  mode = "limited";
  const beforeLimit = await read();
  const beforeCount = attempts.length;
  await assert.rejects(refresh(), { upstreamStatus: 429 });
  await assert.rejects(refresh(), { upstreamStatus: 429 });
  assert.equal(attempts.length, beforeCount + 1);
  assert.equal((await read()).snapshot_id, beforeLimit.snapshot_id);
  mode = "failed";
  await assert.rejects(refresh("https://upstream.example.invalid/bad"));
  assert.equal((await read()).remote?.refresh_route, "cn");
  await refresh("https://upstream.example.invalid/new");
  assert.equal((await read()).remote?.refresh_route, "direct");
  mode = "limited";
  await assert.rejects(refresh("https://upstream.example.invalid/old"), {
    upstreamStatus: 429,
  });
  assert.equal((await read()).remote?.refresh_route, "direct");
  for (const status of [401, 404, 429])
    assert.equal(shouldFallback(new UpstreamHttpError(status)), false);
});

test("real SQLite DO pairs two servers, rejects code replay, selects online backup and sends TLS records only", async (t) => {
  const f = await circleFixture(t, { runtime: true, scriptExecution: true });
  const path = "/admin/refresh-egresses";
  assert.equal((await f.request(path, "alice")).status, 403);
  assert.equal(
    (await f.request(path, "alice", "POST", { action: "add", name: "blocked" }))
      .status,
    403,
  );
  const key = await f.createKey("admin");
  assert.equal((await f.request(path, key.token)).status, 200);
  const env = { REFRESH_EGRESS: await f.getEgress() } as unknown as Bindings;
  const select = () => call<{ id: string; generation: string }>(env, "select");
  const manage = async (data: unknown) => {
    const r = await f.request(path, "admin", "POST", data);
    assert.equal(r.status, 200);
    return (await r.json()).pairing;
  };
  const connect = async (id: string, code: string) =>
    f.dispatch("https://palsproxy.example.test/api/v1/refresh-egress/connect", {
      method: "GET",
      headers: {
        Upgrade: "websocket",
        "X-Device-Id": id,
        "X-Pair-Code": code,
        Authorization: "Bearer " + (await digest(crypto.randomUUID())),
      },
    });
  const ids: string[] = [];
  for (const name of ["one", "two"]) {
    const { id, code } = await manage({ action: "add", name });
    assert.equal(Buffer.from(code.slice(3), "base64url").subarray(0, 16).toString("hex"), id.replaceAll("-", ""));
    const tampered = code.slice(0, -1) + (code.endsWith("A") ? "B" : "A");
    assert.equal((await connect(id, tampered)).status, 403);
    if (ids.length) assert.equal((await connect(ids[0], code)).status, 403);
    ids.push(id);
    const response = await connect(id, code);
    assert.equal(response.status, 101);
    const ws = (
      response as unknown as {
        webSocket: import("@cloudflare/workers-types").WebSocket;
      }
    ).webSocket;
    ws.accept();
    t.after(() => {
      if (ws.readyState === 1) ws.close();
    });
    assert.equal((await connect(id, code)).status, 403);
    ws.addEventListener("message", (e) => {
      if (typeof e.data === "string") {
        const cmd = JSON.parse(e.data);
        if (cmd.host) assert.equal(cmd.host, "example.invalid");
        return;
      }
      const bytes = Buffer.from(e.data);
      assert.equal(bytes[4], 22);
      assert.equal(bytes.includes("private-path"), false);
      ws.send(String(bytes.readUInt32BE()));
    });
  }
  const first = await select();
  assert.equal(first.id, ids[0]);
  const result = await call<{ error: string }>(env, "run", {
    ...first,
    url: "https://example.invalid/private-path",
    format: "auto",
  });
  assert.equal(result.error, "source_connection_interrupted");
  const peers = async () => (await (await f.request(path, "owner")).json()).items;
  const [primary, backup] = await peers();
  assert.ok(primary.connected_at > 0);
  assert.equal(primary.last_success_at, null);
  assert.equal(primary.last_attempt.error, "source_connection_interrupted");
  assert.ok(primary.last_attempt.elapsed_ms >= 0 && primary.last_attempt.at >= primary.connected_at);
  assert.equal(backup.last_attempt, null);
  assert.ok(!JSON.stringify(primary).includes("private-path"));
  await manage({ action: "disable", id: ids[0] });
  assert.equal((await peers())[0].connected_at, null);
  assert.equal((await select()).id, ids[1]);
  const logs = (id:string) => f.request(path+"/"+id+"/logs","owner").then(r=>r.json());
  assert.equal((await f.request(path+"/"+ids[0]+"/logs","alice")).status,403);
  assert.equal((await f.request(path+"/"+ids[0]+"/logs?cursor=NaN","owner")).status,400);
  const entries=await logs(ids[0]);
  assert.deepEqual(entries.items.map((r:{event:string})=>r.event),["disconnected","fetch","connected","paired"]);
  assert.equal(entries.items[1].error,"source_connection_interrupted");
  assert.ok(entries.items[1].elapsed_ms>=0);
  assert.equal(JSON.stringify(entries).includes("private-path"),false);
  await call(env,"run",{...(await select()), url:"https://example.invalid/private-path", format:"auto"});
  const second=await logs(ids[1]);
  assert.equal(second.items[1].event,"failover");
  assert.equal(second.items[1].previous,"one");
  const rotated = await manage({ action: "rotate", id: ids[1] });
  assert.equal(Buffer.from(rotated.code.slice(3), "base64url").subarray(0, 16).toString("hex"), ids[1].replaceAll("-", ""));
  await manage({ action: "rotate", id: ids[1] });
  assert.equal((await connect(ids[1], rotated.code)).status, 403);
  assert.equal(await select(), null);
  const list = await (await f.request(path, "owner")).json();
  assert.equal(list.items.length, 2);
  assert.equal(list.items[1].connected_at, null);
  assert.equal(list.items[1].last_attempt, null);
  assert.equal(JSON.stringify(list).includes("token"), false);
  await manage({action:"enable",id:ids[0]});
  await manage({action:"promote",id:ids[1]});
  assert.equal((await f.request(path,key.token,"POST",{action:"remove",id:ids[1]})).status,200);
  const readAudit = async () => (await f.request("/admin/audit?object=egress","owner")).json();
  let audit = await readAudit();
  for (let i = 0; audit.items.length < 8 && i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    audit = await readAudit();
  }
  assert.equal(audit.items.length,8);
  assert.deepEqual(audit.items.map((e:{action:string})=>e.action).sort(),
    ["egress.add","egress.add","egress.disable","egress.enable","egress.promote","egress.remove","egress.rotate","egress.rotate"]);
  const promote=audit.items.find((e:{action:string})=>e.action==="egress.promote");
  assert.equal(promote.egress_change.before.priority,2);
  assert.equal(promote.egress_change.after.priority,1);
  const removed=audit.items.find((e:{action:string})=>e.action==="egress.remove");
  assert.equal(removed.egress_change.name,"two");
  assert.equal(removed.egress_change.after,null);
  assert.equal(removed.resource_id,ids[1]);
  assert.ok(removed.request_id && removed.actor_id);
  assert.ok(!JSON.stringify([audit,await logs(ids[1])]).includes(rotated.code));
  assert.ok(!JSON.stringify(audit).includes(key.token));
  assert.equal((await f.request("/admin/audit?object=egress","alice")).status,403);
});

test("runtime pages isolate servers, expire after seven days and keep failed audit delivery for replay", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { EgressHistory } = await import("../src/egress/history.ts");
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(statement:string,...args:(number|string|null)[]) {
      const rows=db.prepare(statement).all(...args);
      return {toArray:()=>rows};
    },
  };
  const storage = {sql, getAlarm:async()=>1, setAlarm:async()=>{}};
  const env = {DATABASE_PROVIDER:"postgres"} as Bindings;
  const history = new EgressHistory({storage,waitUntil:()=>{}} as unknown as ConstructorParameters<typeof EgressHistory>[0],env);
  for(let i=0;i<52;i++) history.record("a","fetch",{elapsed_ms:i});
  history.record("b","connected");
  const page=history.list("a");
  assert.equal(page.items.length,50);
  assert.equal(page.items[0].elapsed_ms,51);
  assert.deepEqual(history.list("a",page.next_cursor!).items.map(e=>e.elapsed_ms),[1,0]);
  sql.exec("UPDATE runtime_log SET at=at-604800 WHERE peer='a'");
  assert.equal(history.list("a").items.length,0);
  const event = {id:crypto.randomUUID(),actor_id:crypto.randomUUID(),request_id:crypto.randomUUID(),
    action:"egress.add",resource_id:crypto.randomUUID(),created_at:new Date().toISOString(),
    egress_change:{name:"example",before:null,after:{priority:1,enabled:true,paired:false}}};
  history.enqueue(event);
  await history.alarm();
  assert.equal(sql.exec("SELECT * FROM runtime_log").toArray().length,1);
  assert.equal(sql.exec("SELECT * FROM pending_audit").toArray().length,1);
  const sent:unknown[]=[];
  env.PG_IDENTITY_RPC={call:async (_:string,body:unknown)=>{sent.push(body);return {ok:true};}} as unknown as Bindings["PG_IDENTITY_RPC"];
  await history.alarm();
  assert.deepEqual(sent,[event]);
  assert.equal(sql.exec("SELECT * FROM pending_audit").toArray().length,0);
  db.close();
});
