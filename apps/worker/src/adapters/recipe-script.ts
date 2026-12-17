import type {
  AbortSignal as WorkerAbortSignal,
  WorkerLoader,
  WorkerLoaderWorkerCode,
} from "@cloudflare/workers-types";
import {
  recipeContext,
  prepareRecipe,
  RecipeError,
} from "@palsproxy/subscriptions/recipe";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { RecipeParameters } from "@palsproxy/contracts";

const wrapper = `
const stringify=JSON.stringify.bind(JSON), encode=new TextEncoder(), Reply=Response;
const quiet=Object.freeze(Object.fromEntries(['log','info','warn','error','debug','trace','dir','table','assert','time','timeEnd','timeLog','count','countReset','group','groupEnd','groupCollapsed','clear','profile','profileEnd'].map(k=>[k,()=>{}])));
// Keep the same guest surface when workerd provides a process shim.
Object.defineProperty(globalThis,'process',{value:undefined,writable:false,configurable:false});
Object.defineProperty(globalThis,'console',{value:quiet,writable:false,configurable:false});
export default {async fetch(request){
 try {
  const ctx=await request.json();
  const {default:build}=await import('./user.js');
  if(typeof build!=='function')return new Reply('',{status:422});
  const result=stringify(await build(ctx));
  if(typeof result!=='string'||encode.encode(result).byteLength>262144)return new Reply('',{status:422});
  return new Reply(result,{headers:{'Content-Type':'application/json'}});
 }catch{return new Reply('',{status:422});}
}};`;

/** Separate isolate, no inherited bindings or egress. Never evaluate uploaded code in the parent. */
export function recipeWorkerCode(source: string): WorkerLoaderWorkerCode {
  if (new TextEncoder().encode(source).byteLength > 65536 || !source.trim())
    throw new RecipeError("invalid_script_source");
  return {
    compatibilityDate: "2026-08-06",
    mainModule: "runner.js",
    modules: { "runner.js": wrapper, "user.js": source },
    env: {},
    globalOutbound: null,
    limits: { cpuMs: 50, subRequests: 0 },
  };
}
/** Internal adapter only: resource-limit enforcement must be proven before exposing execution APIs. */
export async function runRecipeScript(
  loader: WorkerLoader,
  source: string,
  nodes: readonly RenderNode[],
  params?: RecipeParameters,
) {
  const code = recipeWorkerCode(source),
    input = JSON.stringify(recipeContext(nodes, params));
  if (new TextEncoder().encode(input).byteLength > 262144)
    throw new RecipeError("script_input_too_large");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new RecipeError("script_timeout"));
    }, 2000);
  });
  const execute = async () => {
    try {
      // A new instance per execution prevents cross-member global state reuse.
      const response = await loader
        .get(crypto.randomUUID(), async () => code)
        .getEntrypoint()
        .fetch("https://script.invalid/", {
          method: "POST",
          body: input,
          signal: controller.signal as unknown as WorkerAbortSignal,
        });
      if (!response.ok || !response.body)
        throw new RecipeError("script_failed");
      const reader = response.body.getReader();
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 262144) throw new RecipeError("script_output_too_large");
          chunks.push(chunk.value);
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return prepareRecipe(
        nodes,
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      ).plan;
    } catch (error) {
      if (error instanceof RecipeError) throw error;
      throw new RecipeError("script_failed");
    }
  };
  try {
    return await Promise.race([execute(), timeout]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
