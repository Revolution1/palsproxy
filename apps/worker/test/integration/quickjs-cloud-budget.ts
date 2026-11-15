import wasm from "@jitl/quickjs-wasmfile-release-sync/wasm";
import { runQuickJSRecipe } from "../../src/adapters/recipe-quickjs.ts";
import {
  RecipeError,
  type RecipeInputNode,
} from "@palsproxy/subscriptions/recipe";

// Remote-preview-only fixed fixtures. No upload endpoint, bindings, real nodes or secrets.
const nodes: RecipeInputNode[] = Array.from({ length: 1000 }, (_, index) => ({
  source_id: "10000000-0000-4000-8000-000000000001",
  node_id: "20000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
  node: {
    name: "Synthetic " + index,
    protocol: "ss",
    server: "example.invalid",
    port: 443,
    password: "synthetic-only",
    cipher: "aes-128-gcm",
    udp: true,
  },
}));
const valid = `export default async ctx=>{
 await Promise.resolve();
 if(typeof fetch!=='undefined'||typeof process!=='undefined'||typeof require!=='undefined'||typeof console!=='undefined')throw Error();
 if(ctx.nodes.some(n=>'password' in n||'server' in n))throw Error();
 if(globalThis.used)throw Error();globalThis.used=true;
 return {sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'all',name:'All',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'all'}}]};
}`;
const cases = [
  { name: "normal", source: valid, count: 1, expected: "ok" },
  { name: "maximum_nodes", source: valid, count: 1000, expected: "ok" },
  {
    name: "loop",
    source: "export default ()=>{while(true){}}",
    count: 1,
    expected: "script_budget_exceeded",
  },
  {
    name: "module_loop",
    source: "while(true){};export default ()=>({})",
    count: 1,
    expected: "script_budget_exceeded",
  },
  {
    name: "memory",
    source:
      "export default ()=>{const a=[];for(let i=0;i<200;i++)a.push(i+'x'.repeat(1048576));return {}}",
    count: 1,
    expected: "script_failed",
  },
  {
    name: "pending",
    source: "export default ()=>new Promise(()=>{})",
    count: 1,
    expected: "script_unsettled",
  },
  {
    name: "serialize_loop",
    source: "export default ()=>({toJSON(){while(true){}}})",
    count: 1,
    expected: "script_budget_exceeded",
  },
  {
    name: "output",
    source: "export default ()=>({text:'x'.repeat(262145)})",
    count: 1,
    expected: "script_failed",
  },
  {
    name: "import",
    source: "import x from 'cloudflare:workers';export default ()=>x",
    count: 1,
    expected: "script_failed",
  },
] as const;
export default {
  async fetch(request: Request) {
    const selected = cases.find(
      (c) => new URL(request.url).pathname === "/" + c.name,
    );
    if (request.method !== "GET" || !selected)
      return new Response("", { status: 404 });
    let actual = "ok",
      outputNodes = 0;
    try {
      outputNodes = (
        await runQuickJSRecipe(
          selected.source,
          nodes.slice(0, selected.count),
          wasm,
        )
      ).nodes.length;
    } catch (error) {
      actual = error instanceof RecipeError ? error.code : "unexpected_failure";
    }
    const passed =
      actual === selected.expected &&
      (actual !== "ok" || outputNodes === selected.count);
    return Response.json(
      { case: selected.name, passed, actual, output_nodes: outputNodes },
      { status: passed ? 200 : 422, headers: { "Cache-Control": "no-store" } },
    );
  },
};
