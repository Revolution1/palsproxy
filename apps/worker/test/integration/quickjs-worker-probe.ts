import { createTestWorker } from "../fixtures/miniflare.ts";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { nodes, valid } from "./quickjs-recipe-probe.ts";
export async function probeWorker() {
  const script = await build({
    stdin: {
      contents: `
import {newQuickJSWASMModuleFromVariant,newVariant} from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import wasm from './engine.wasm';
import {runQuickJSRecipe} from './src/adapters/recipe-quickjs.ts';
export default {async fetch(){
 const results=[];
 for(const source of ['42','while(true){}','const a=[];for(let i=0;i<200;i++)a.push(i+"x".repeat(1024*1024))']){
  const memory=new WebAssembly.Memory({initial:256,maximum:512});
  const engine=await newQuickJSWASMModuleFromVariant(newVariant(variant,{wasmModule:wasm,wasmMemory:memory}));
  const runtime=engine.newRuntime();runtime.setMemoryLimit(8*1024*1024);runtime.setMaxStackSize(128*1024);
  let ticks=0;runtime.setInterruptHandler(()=>++ticks>1000);
  const context=runtime.newContext();let rejected=false;
  try{const r=context.evalCode(source);rejected=!!r.error;(r.error??r.value).dispose();}
  finally{context.dispose();runtime.dispose();}
  results.push({rejected,bytes:memory.buffer.byteLength,ticks});
 }
 const nodes=${JSON.stringify(nodes)}, valid=${JSON.stringify(valid)};
 const adapter=[];
 for(let i=0;i<5;i++){
  try{await runQuickJSRecipe("export default ()=>{const a=[];for(let i=0;i<200;i++)a.push(i+'x'.repeat(1048576));return {}}",nodes,wasm);adapter.push('unexpected_success');}
  catch(error){adapter.push(error.code);}
  const plan=await runQuickJSRecipe(valid,nodes,wasm);if(plan.nodes.length!==1)throw Error('bad recovery');
 }
 const concurrent = await Promise.allSettled(Array.from({length:8},()=>runQuickJSRecipe(valid,nodes,wasm)));
 const concurrency = concurrent.map(result=>result.status==='fulfilled'?'success':result.reason.code);
 const failedConcurrent = await Promise.allSettled([
   runQuickJSRecipe('export default ()=>{while(true){}}',nodes,wasm),
   runQuickJSRecipe(valid,nodes,wasm)
 ]);
 const failedConcurrency=failedConcurrent.map(result=>result.status==='fulfilled'?'success':result.reason.code);
 const recovered=await runQuickJSRecipe(valid,nodes,wasm);
 return Response.json({results,adapter,concurrency,failedConcurrency,recovered:recovered.nodes.length});
}}`,
      resolveDir: fileURLToPath(new URL("../../", import.meta.url)),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd"],
    external: ["./engine.wasm"],
    write: false,
  });
  const runtime = createTestWorker({
    modules: [
      {
        type: "ESModule",
        path: "entry.js",
        contents: script.outputFiles[0].text,
      },
      {
        type: "CompiledWasm",
        path: "engine.wasm",
        contents: await readFile(
          import.meta
            .resolve("@jitl/quickjs-wasmfile-release-sync/wasm")
            .replace("file://", ""),
        ),
      },
    ],
    compatibilityDate: "2026-08-06",
  });
  try {
    const response = await runtime.dispatchFetch("https://probe.invalid/");
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      results: {
        rejected: boolean;
        bytes: number;
        ticks: number;
      }[];
      adapter: string[];
      concurrency: string[];
      failedConcurrency: string[];
      recovered: number;
    };
    const results = payload.results;
    assert.deepEqual(payload.concurrency, [
      "success",
      ...Array(7).fill("script_busy"),
    ]);
    assert.deepEqual(payload.failedConcurrency, [
      "script_budget_exceeded",
      "script_busy",
    ]);
    assert.equal(payload.recovered, 1);
    assert.deepEqual(payload.adapter, Array(5).fill("script_failed"));
    assert.deepEqual(
      results.map((r) => r.rejected),
      [false, true, true],
    );
    assert(results.every((r) => r.bytes <= 32 * 1024 * 1024));
    console.log(
      JSON.stringify({
        probe: "worker",
        passed: true,
        results,
        adapter: payload.adapter,
        concurrency: payload.concurrency,
        failedConcurrency: payload.failedConcurrency,
      }),
    );
  } finally {
    await runtime.dispose();
  }
}
