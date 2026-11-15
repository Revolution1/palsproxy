import wasm from "@jitl/quickjs-wasmfile-release-sync/wasm";
import { runQuickJSRecipe } from "./adapters/recipe-quickjs.ts";
import type { Bindings } from "./types.ts";
/** HTTP, scheduled and durable invocations use the same isolated script runtime. */
export function executionBindings(env: Bindings): Bindings {
  return {
    ...env,
    RECIPE_RUNNER:
      env.SCRIPT_EXECUTION_ENABLED === "true"
        ? (source, nodes, params) =>
            runQuickJSRecipe(source, nodes, wasm, params)
        : undefined,
  };
}
