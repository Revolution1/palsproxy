import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  readLocalText,
  localContextNodes,
  localContextParameters,
} from "../../../packages/subscriptions/tools/local-input.ts";
import { prepareRoutedRecipe } from "../../../packages/subscriptions/src/recipe-restrictions.ts";
import { RenderError } from "../../../packages/subscriptions/src/render-error.ts";
import { RecipeError } from "@palsproxy/subscriptions/recipe";
import { runQuickJSRecipe } from "../src/adapters/recipe-quickjs.ts";

async function runChild(input: string): Promise<string> {
  const child = spawn(
    process.execPath,
    ["--max-old-space-size=96", fileURLToPath(import.meta.url), "--child"],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  let output = "",
    errors = "",
    timeout = false;
  const timer = setTimeout(() => {
    timeout = true;
    child.kill("SIGKILL");
  }, 10000);
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
    if (Buffer.byteLength(output) > 524288) child.kill("SIGKILL");
  });
  child.stderr.on("data", (chunk) => {
    errors = (errors + chunk.toString()).slice(-4096);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  const cancel = () => {
    child.kill("SIGKILL");
  };
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const status = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    if (timeout) throw new RecipeError("script_timeout");
    if (status !== 0) {
      let code = "script_runner_failed";
      try {
        const data = JSON.parse(errors);
        if (typeof data.error === "string" && /^[a-z_]{1,80}$/.test(data.error))
          code = data.error;
      } catch {}
      throw new RecipeError(code);
    }
    JSON.parse(output);
    return output;
  } finally {
    clearTimeout(timer);
    child.kill("SIGKILL");
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
}
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--child") {
    process.stdin.setEncoding("utf8");
    let input = "";
    for await (const chunk of process.stdin) {
      input += chunk.toString();
      if (Buffer.byteLength(input) > 524288)
        throw new RecipeError("local_input_too_large");
    }
    const { source, context } = JSON.parse(input);
    if (typeof source !== "string")
      throw new RecipeError("invalid_script_source");
    const nodes = localContextNodes(context, true);
    const plan = await runQuickJSRecipe(
      source,
      nodes,
      undefined,
      localContextParameters(context),
    );
    process.stdout.write(
      JSON.stringify({
        state: "local-preview",
        distribution_checked: false,
        plan: prepareRoutedRecipe(nodes, plan).plan,
        settings: {},
      }) + "\n",
    );
  } else {
    if (args.length !== 2)
      throw new RecipeError("usage_script_check_script_js_context_json");
    const source = await readLocalText(args[0], 65536);
    const context = JSON.parse(await readLocalText(args[1], 262144));
    localContextNodes(context, true);
    localContextParameters(context);
    process.stdout.write(await runChild(JSON.stringify({ source, context })));
  }
} catch (error) {
  process.stderr.write(
    JSON.stringify({
      error: error instanceof RecipeError || error instanceof RenderError ? error.code : "invalid_local_input",
    }) + "\n",
  );
  process.exitCode = 1;
}
