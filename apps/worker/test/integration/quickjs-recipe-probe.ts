import assert from "node:assert/strict";
import { runQuickJSRecipe } from "../../src/adapters/recipe-quickjs.ts";
import type { RenderNode } from "@palsproxy/subscriptions/render";
export const nodes: RenderNode[] = [
  {
    source_id: "10000000-0000-4000-8000-000000000001",
    node_id: "20000000-0000-4000-8000-000000000001",
    node: {
      name: "safe",
      protocol: "ss",
      server: "private.example.invalid",
      port: 443,
      password: "synthetic-secret",
      cipher: "aes-128-gcm",
      udp: true,
    },
  },
];
export const valid = `export default async function(ctx){
 await Promise.resolve();
 if(typeof fetch!=='undefined'||typeof process!=='undefined'||typeof require!=='undefined'||typeof console!=='undefined')throw Error('host');
 if('password' in ctx.nodes[0]||'server' in ctx.nodes[0])throw Error('credentials');
 globalThis.count=(globalThis.count||0)+1;if(globalThis.count!==1)throw Error('reuse');
 const ref=ctx.nodes[0].ref;
 return {sdk_version:'1',target:'clash-meta',nodes:[{ref}],groups:[{id:'daily',name:'Daily',type:'select',members:[{kind:'node',ref}]}],rules:[{type:'MATCH',policy:{kind:'group',id:'daily'}}]};
}`;
export async function probeRecipe() {
  for (let i = 0; i < 2; i++)
    assert.equal((await runQuickJSRecipe(valid, nodes)).nodes.length, 1);
  const failures: [string, string][] = [
    ["export default ()=>{while(true){}}", "script_budget_exceeded"],
    ["while(true){};export default ()=>({})", "script_budget_exceeded"],
    ["export default ()=>new Promise(()=>{})", "script_unsettled"],
    [
      "export default ()=>{const a=[];for(let i=0;i<200;i++)a.push(i+'x'.repeat(1048576));return {}}",
      "script_failed",
    ],
    [
      "import x from 'cloudflare:workers';export default ()=>x",
      "script_failed",
    ],
    [
      "export default ()=>({toJSON(){while(true){}}})",
      "script_budget_exceeded",
    ],
    ["export default ()=>({text:'x'.repeat(262145)})", "script_failed"],
    ["export default ()=>{throw Error('synthetic-secret')}", "script_failed"],
    [
      valid.replace(
        "const ref=ctx.nodes[0].ref;",
        "const ref='30000000-0000-4000-8000-000000000001:40000000-0000-4000-8000-000000000001';",
      ),
      "unknown_node_reference",
    ],
  ];
  for (const [index, [source, code]] of failures.entries()) {
    console.log(JSON.stringify({ recipe_case: index }));
    await assert.rejects(runQuickJSRecipe(source, nodes), {
      code,
      message: code,
    });
    assert.equal((await runQuickJSRecipe(valid, nodes)).nodes.length, 1);
  }
  // Guest mutations cannot replace the serializer captured before import.
  assert.equal(
    (await runQuickJSRecipe("JSON.stringify=()=>'{bad';\n" + valid, nodes))
      .nodes.length,
    1,
  );
  console.log(
    JSON.stringify({
      probe: "recipe",
      expectations_met: true,
      production_ready: false,
      cleanup_failure_reproduced: false,
      cases: failures.length + 3,
    }),
  );
}
