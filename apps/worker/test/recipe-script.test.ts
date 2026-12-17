import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { recipeWorkerCode } from "../src/adapters/recipe-script.ts";
const source = `export default async function(ctx){
 const node=ctx.nodes[0];
 return {sdk_version:'1',target:'clash-meta',nodes:[{ref:node.ref,name:node.name}],groups:[{id:'main',name:'Main',type:'select',members:[{kind:'node',ref:node.ref}]}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]};
}`;
test("script descriptor has no inherited bindings, outbound access or reusable global state", () => {
  const code = recipeWorkerCode(source);
  assert.equal(code.globalOutbound, null);
  assert.deepEqual(code.env, {});
  assert.deepEqual(code.limits, { cpuMs: 50, subRequests: 0 });
  assert.equal(Object.keys(code.modules).length, 2);
  assert.throws(() => recipeWorkerCode("x".repeat(65537)), {
    code: "invalid_script_source",
  });
});
test("real Worker Loader executes async recipes without parent secrets, network or cross-run state", async (t) => {
  const bundle = await build({
    stdin: {
      contents: `import {runRecipeScript} from './apps/worker/src/adapters/recipe-script.ts';
 const nodes=[{source_id:'10000000-0000-4000-8000-000000000001',node_id:'20000000-0000-4000-8000-000000000001',node:{name:'safe',protocol:'ss',server:'secret.example.invalid',port:443,password:'synthetic-secret',cipher:'aes-128-gcm',udp:true}}];
 export default {async fetch(request,env){try{return Response.json(await runRecipeScript(env.LOADER,await request.text(),nodes,{prefix:'参数-',enabled:false}));}catch(error){return Response.json({code:error.code},{status:422});}}};`,
      resolveDir: fileURLToPath(new URL("../../../", import.meta.url)),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
  });
  const mf = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    workerLoaders: { LOADER: {} },
    bindings: { PRIVATE_TEST_SECRET: "parent-only-secret" },
  });
  t.after(() => mf.dispose());
  const run = async (script: string) =>
    mf.dispatchFetch("https://example.test/", { method: "POST", body: script });
  const ok = await run(source);
  assert.equal(ok.status, 200);
  const plan: any = await ok.json();
  assert.equal(plan.nodes[0].name, "safe");
  const parameterized = await run(source.replace("name:node.name", "name:ctx.params.prefix+node.name"));
  assert.equal(parameterized.status, 200);
  assert.equal((await parameterized.json() as any).nodes[0].name, "参数-safe");
  const probe = source.replace(
    "const node=ctx.nodes[0];",
    `const node=ctx.nodes[0];
 if('password' in node || 'server' in node)throw Error('unsafe context');
 if(typeof process!=='undefined'||typeof require!=='undefined')throw Error('host access');
 const {env}=await import('cloudflare:workers');if(Object.keys(env).length)throw Error('bindings inherited');
 let blocked=false;try{await fetch('https://example.com')}catch{blocked=true}if(!blocked)throw Error('network allowed');
 globalThis.count=(globalThis.count||0)+1;if(globalThis.count!==1)throw Error('state reused');`,
  );
  assert.equal((await run(probe)).status, 200);
  assert.equal((await run(probe)).status, 200);
  const failed = await run(
    `export default ()=>{throw Error('synthetic-secret')}`,
  );
  assert.equal(failed.status, 422);
  assert.deepEqual(await failed.json(), { code: "script_failed" });
  const oversized = await run("export default ()=>({text:'x'.repeat(262145)})");
  assert.equal(oversized.status, 422);
  assert.deepEqual(await oversized.json(), { code: "script_failed" });
  const delayed = await run(
    "export default async()=>{await new Promise(resolve=>setTimeout(resolve,10000));return {}} ",
  );
  assert.equal(delayed.status, 422);
  assert.deepEqual(await delayed.json(), { code: "script_timeout" });
  const revoked = await run(
    source.replace(
      "ref:node.ref",
      'ref:"30000000-0000-4000-8000-000000000001:40000000-0000-4000-8000-000000000001"',
    ),
  );
  assert.equal(revoked.status, 422);
  assert.deepEqual(await revoked.json(), { code: "unknown_node_reference" });
});
