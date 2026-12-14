import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import {
  readLocalText,
  localContextNodes,
  localContextParameters,
} from "./local-input.ts";
import { compileTemplate } from "../src/template.ts";
import { prepareRoutedRecipe } from "../src/recipe-restrictions.ts";
import { RenderError } from "../src/render-error.ts";
import { RecipeError } from "../src/recipe.ts";

try {
  const args = process.argv.slice(2);
  if (args.length !== 2)
    throw new RecipeError("usage_template_check_template_json_context_json");
  const template = parseTemplateSource({
    source: await readLocalText(args[0], 65536),
    format: /\.ya?ml$/i.test(args[0]) ? "yaml" : "json",
  });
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
      plan: prepareRoutedRecipe(nodes, result.plan).plan,
    }) + "\n",
  );
} catch (error) {
  // Do not echo JSON parser messages, paths or untrusted input.
  process.stderr.write(
    JSON.stringify({
      error: error instanceof RecipeError || error instanceof RenderError ? error.code : "invalid_local_input",
    }) + "\n",
  );
  process.exitCode = 1;
}
