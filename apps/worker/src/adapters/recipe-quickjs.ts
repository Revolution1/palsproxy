import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSContext,
} from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import {
  prepareRecipe,
  recipeContext,
  RecipeError,
  type RecipeInputNode,
} from "@palsproxy/subscriptions/recipe";
import type { RecipeParameters } from "@palsproxy/contracts";

let running = false;

/** Internal only until all execution/public API gates pass. User code runs inside WASM, never host eval. */
export async function runQuickJSRecipe(
  source: string,
  nodes: readonly RecipeInputNode[],
  wasmModule?: WebAssembly.Module,
  params?: RecipeParameters,
) {
  if (running) throw new RecipeError("script_busy");
  running = true;
  try {
    return await executeRecipe(source, nodes, wasmModule, params);
  } finally {
    running = false;
  }
}

async function executeRecipe(
  source: string,
  nodes: readonly RecipeInputNode[],
  wasmModule?: WebAssembly.Module,
  params?: RecipeParameters,
) {
  const encoder = new TextEncoder();
  if (!source.trim() || encoder.encode(source).length > 65536)
    throw new RecipeError("invalid_script_source");
  const input = JSON.stringify(recipeContext(nodes, params));
  if (encoder.encode(input).length > 262144)
    throw new RecipeError("script_input_too_large");
  // A fresh module and hard-capped memory per execution; no shared guest heap or host bindings.
  const memory = new WebAssembly.Memory({ initial: 256, maximum: 512 });
  const engine = await newQuickJSWASMModuleFromVariant(
    newVariant(variant, {
      wasmMemory: memory,
      ...(wasmModule ? { wasmModule } : {}),
    }),
  );
  const runtime = engine.newRuntime();
  const contexts = new Set<QuickJSContext>();
  const newContext = runtime.newContext.bind(runtime);
  // Pending-job handling can create an additional context; runtime.dispose does not own it.
  runtime.newContext = (options) => {
    const created = newContext(options);
    contexts.add(created);
    return created;
  };
  runtime.setMemoryLimit(8 * 1024 * 1024);
  runtime.setMaxStackSize(128 * 1024);
  let ticks = 0;
  runtime.setInterruptHandler(() => ++ticks > 1000);
  runtime.setModuleLoader((name) => {
    if (name !== "user") throw Error("module_unavailable");
    return source;
  });
  const context = runtime.newContext();
  try {
    // Capture serialization before loading the module; do not dump guest objects through host callbacks.
    const result = context.evalCode(
      `(async()=>{
      const stringify=JSON.stringify, parse=JSON.parse;
      const input=parse(${JSON.stringify(input)});
      const {default:build}=await import('user');
      if(typeof build!=='function')throw Error();
      const output=stringify(await build(input));
      if(typeof output!=='string'||output.length>262144)throw Error();
      return output;
    })()`,
      "runner.js",
    );
    if (result.error) {
      result.error.dispose();
      throw new RecipeError("script_failed");
    }
    try {
      let jobs = 0;
      while (runtime.hasPendingJob()) {
        if (++jobs > 1000) throw new RecipeError("script_budget_exceeded");
        const batch = runtime.executePendingJobs(1);
        if (batch.error) {
          batch.error.dispose();
          throw new RecipeError("script_failed");
        }
      }
      const state = context.getPromiseState(result.value);
      if (state.type === "pending") throw new RecipeError("script_unsettled");
      if (state.type === "rejected") {
        state.error.dispose();
        throw new RecipeError("script_failed");
      }
      let output: string;
      try {
        output = context.getString(state.value);
      } finally {
        state.value.dispose();
      }
      if (encoder.encode(output).length > 262144)
        throw new RecipeError("script_output_too_large");
      return prepareRecipe(nodes, JSON.parse(output)).plan;
    } finally {
      result.value.dispose();
    }
  } catch (error) {
    if (ticks > 1000) throw new RecipeError("script_budget_exceeded");
    if (error instanceof RecipeError) throw error;
    throw new RecipeError("script_failed");
  } finally {
    let failed = false;
    for (const owned of contexts) {
      try {
        if (owned.alive) owned.dispose();
      } catch {
        failed = true;
      }
    }
    contexts.clear();
    try {
      runtime.dispose();
    } catch {
      failed = true;
    }
    if (failed) throw new RecipeError("script_runtime_failed");
  }
}
