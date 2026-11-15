import {
  readLocalText,
  localContextNodes,
  localContextParameters,
} from "./local-input.ts";
import { compileTemplate } from "../src/template.ts";
import { RecipeError } from "../src/recipe.ts";

try {
  const args = process.argv.slice(2);
  if (args.length !== 2)
    throw new RecipeError("usage_template_check_template_json_context_json");
  const template = JSON.parse(await readLocalText(args[0], 65536));
  const context = JSON.parse(await readLocalText(args[1], 262144));
  const nodes = localContextNodes(context, true);
  const result = compileTemplate(
    nodes,
    template,
    undefined,
    localContextParameters(context),
  );
  process.stdout.write(
    JSON.stringify({
      state: "local-preview",
      distribution_checked: false,
      ...result,
    }) + "\n",
  );
} catch (error) {
  // Do not echo JSON parser messages, paths or untrusted input.
  process.stderr.write(
    JSON.stringify({
      error: error instanceof RecipeError ? error.code : "invalid_local_input",
    }) + "\n",
  );
  process.exitCode = 1;
}
