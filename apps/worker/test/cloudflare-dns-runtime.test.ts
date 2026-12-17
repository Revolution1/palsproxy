import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { type Request as MiniflareRequest } from "miniflare";
import { fileURLToPath } from "node:url";
test("official DNS SDK executes in Workers without Node compatibility or live credentials", async (t) => {
  const zone = "a".repeat(32),
    id = "b".repeat(32),
    name = "node.example.com";
  const bundle = await build({
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd"],
    write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)),
      contents: `
 import {CloudflareDNS} from './cloudflare-dns.ts';
 export default {async fetch(request){
  const adapter=new CloudflareDNS({token:'runtime-fixture-token',zone_id:'${zone}',zone_name:'example.com',names:['${name}']});
  try{const authority=await adapter.authoritySnapshot('${name}');const zone=await adapter.zone();const records=await adapter.records('${name}');const result=await adapter.submit('${name}',[{action:'update',before:records[0],after:{name:'${name}',type:'A',content:'192.0.2.2',ttl:300,proxied:false}}]);return Response.json({zone,records,result,authority});}catch(e){return Response.json({error:e.code??'failed'},{status:500});}
 }};`,
    },
  });
  const calls: string[] = [];
  let redirect = false;
  const mf = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    outboundService: async (request: MiniflareRequest) => {
      const url = new URL(request.url);
      calls.push(url.pathname);
      assert.equal(url.origin, "https://api.cloudflare.com");
      assert.equal(
        request.headers.get("authorization"),
        "Bearer runtime-fixture-token",
      );
      if (redirect)
        return new Response(null, {
          status: 302,
          headers: { location: "https://untrusted.invalid/" },
        });
      if (url.pathname.endsWith("/batch")) {
        const input = (await request.json()) as any;
        assert.equal(input.patches[0].id, id);
        assert.equal(input.patches[0].content, "192.0.2.2");
        return Response.json({ success: true, result: { patches: [{ id }] } });
      }
      if (url.pathname.endsWith("/dns_records"))
        return Response.json({
          success: true,
          result:
            url.searchParams.get("name.exact") === name
              ? [
                  {
                    id,
                    name,
                    type: "A",
                    content: "192.0.2.1",
                    ttl: 300,
                    proxied: false,
                  },
                ]
              : [],
          result_info: {
            page: 1,
            per_page: 100,
            count: url.searchParams.get("name.exact") === name ? 1 : 0,
            total_count: url.searchParams.get("name.exact") === name ? 1 : 0,
            total_pages: 1,
          },
        });
      return Response.json({
        success: true,
        result: {
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        },
      });
    },
  });
  t.after(() => mf.dispose());
  const response = await mf.dispatchFetch("https://local.invalid/");
  assert.equal(
    response.status,
    200,
    JSON.stringify({ body: await response.clone().text(), calls }),
  );
  const result = (await response.json()) as any;
  assert.equal(result.result.state, "accepted");
  assert.equal(result.records[0].version.length, 64);
  assert.equal(result.authority.state, "eligible");
  assert.equal(calls.length, 6);
  redirect = true;
  const rejected = await mf.dispatchFetch("https://local.invalid/");
  assert.equal(rejected.status, 500);
  assert.equal(calls.length, 7);
});

test("Workers preserves creation markers and recovers a lost batch receipt without repeating writes", async (t) => {
  const zone = "a".repeat(32),
    id = "b".repeat(32),
    name = "node.example.com",
    operation = "afc8a08a-3765-4ca6-8f54-924e037a7ab4";
  const bundle = await build({
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd"],
    write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)),
      contents: `
 import {CloudflareDNS} from './cloudflare-dns.ts';
 export default {async fetch(){const adapter=new CloudflareDNS({token:'runtime-recovery-fixture',zone_id:'${zone}',zone_name:'example.com',names:['${name}']});
 const after={name:'${name}',type:'A',content:'192.0.2.1',ttl:300,proxied:false};
 let outcome;try{await adapter.submit('${name}',[{action:'create',after}],'${operation}');outcome='unexpected';}catch(e){outcome=e.code;}
 const recovery=await adapter.recoverCreation('${name}','${operation}',[after]);
 return Response.json({outcome,recovery,records:await adapter.records('${name}')});}};`,
    },
  });
  let writes = 0,
    reads = 0;
  let stored: any[] = [];
  const mf = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    outboundService: async (request: MiniflareRequest) => {
      const url = new URL(request.url);
      assert.equal(url.origin, "https://api.cloudflare.com");
      if (url.pathname.endsWith("/batch")) {
        writes++;
        const body = (await request.json()) as any;
        assert.equal(body.posts[0].comment, "palsproxy:v1:" + operation);
        assert(!body.posts[0].tags);
        stored = [{ ...body.posts[0], id }];
        return Response.json(
          { success: false, errors: [{ message: "lost fixture reply" }] },
          { status: 500 },
        );
      }
      reads++;
      assert.equal(request.method, "GET");
      assert.equal(url.searchParams.get("name.exact"), name);
      return Response.json({
        success: true,
        result: stored,
        result_info: {
          page: 1,
          per_page: 100,
          count: 1,
          total_count: 1,
          total_pages: 1,
        },
      });
    },
  });
  t.after(() => mf.dispose());
  const response = await mf.dispatchFetch("https://local.invalid/");
  assert.equal(response.status, 200);
  const result = (await response.json()) as any;
  assert.equal(result.outcome, "outcome_unknown");
  assert.equal(result.recovery.state, "confirmed");
  assert.equal(result.recovery.records[0].id, id);
  assert(!JSON.stringify(result.records).includes("palsproxy:v1:"));
  assert.equal(writes, 1);
  assert.equal(reads, 2);
});

test("certificate TXT lifecycle uses the official SDK in Workers and preserves unrelated TXT values", async (t) => {
  const zone = "a".repeat(32),
    id = "b".repeat(32),
    other = "c".repeat(32),
    name = "node.example.com",
    target = "_acme-challenge." + name;
  const bundle = await build({
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd"],
    write: false,
    stdin: {
      resolveDir: fileURLToPath(new URL("../src/adapters/", import.meta.url)),
      contents: `
 import {CloudflareDNS} from './cloudflare-dns.ts';
 export default {async fetch(){const dns=new CloudflareDNS({token:'runtime-txt-token',zone_id:'${zone}',zone_name:'example.com',names:['${name}']});
 const op='afc8a08a-3765-4ca6-8f54-924e037a7ab4',value='${"a".repeat(43)}';
 const created=await dns.createCertificateTXT('${name}',value,op);
 const observed=await dns.recoverCertificateTXT('${name}',value,op);
 if(observed.state!=='found')return new Response('missing',{status:500});
 const deleted=await dns.deleteCertificateTXT('${name}',value,op,observed.record);
 const again=await dns.deleteCertificateTXT('${name}',value,op,observed.record);
 return Response.json({created,observed,deleted,again});}};`,
    },
  });
  let records: any[] = [
    {
      id: other,
      name: target,
      type: "TXT",
      content: "unrelated",
      ttl: 300,
      proxied: false,
    },
  ];
  const writes: any[] = [];
  const mf = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    outboundService: async (request: MiniflareRequest) => {
      const url = new URL(request.url);
      assert.equal(url.origin, "https://api.cloudflare.com");
      assert.equal(
        request.headers.get("authorization"),
        "Bearer runtime-txt-token",
      );
      let result: unknown;
      if (url.pathname.endsWith("/batch")) {
        const body = (await request.json()) as any;
        writes.push(body);
        if (body.posts) {
          records.push({
            ...body.posts[0],
            id,
            proxied: false,
            modified_on: "v1",
          });
          result = { posts: [{ id }] };
        } else {
          assert.deepEqual(body.deletes, [{ id }]);
          records = records.filter((row) => row.id !== id);
          result = { deletes: [{ id }] };
        }
      } else if (url.pathname.endsWith("/dns_records")) {
        const rows = records.filter(
          (row) => row.name === url.searchParams.get("name.exact"),
        );
        return Response.json({
          success: true,
          result: rows,
          result_info: {
            page: 1,
            per_page: 100,
            count: rows.length,
            total_count: rows.length,
            total_pages: 1,
          },
        });
      } else
        result = {
          id: zone,
          name: "example.com",
          status: "active",
          type: "full",
        };
      return Response.json({ success: true, result });
    },
  });
  t.after(() => mf.dispose());
  const response = await mf.dispatchFetch("https://worker.test");
  assert.equal(response.status, 200, await response.clone().text());
  const output = (await response.json()) as any;
  assert.equal(output.created.id, id);
  assert.equal(output.observed.record.id, id);
  assert.equal(output.deleted.state, "accepted");
  assert.equal(output.again.state, "absent");
  assert.equal(writes.length, 2);
  assert.equal(records.length, 1);
  assert.equal(records[0].id, other);
});
