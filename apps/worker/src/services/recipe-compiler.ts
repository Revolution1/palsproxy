import { parseTemplateSource } from "@palsproxy/subscriptions/template-source";
import { scriptExecutionStore } from "../repositories/script-executions.ts";
import { usageBudgetStore } from "../repositories/usage-budgets.ts";
import {
  recipeBundleSchema,
  recipeDraftTemplateSchema,
  resolveRecipeParameters,
  type RecipeParameters,
  type z,
} from "@palsproxy/contracts";
import { compileTemplate } from "@palsproxy/subscriptions/template";
import type { RenderNode } from "@palsproxy/subscriptions/render";
import type { Bindings } from "../types.ts";
import { AppError } from "./errors.ts";
import { RecipeError } from "@palsproxy/subscriptions/recipe";
function compileParameterizedTemplate(
  ...args: Parameters<typeof compileTemplate>
) {
  try {
    return compileTemplate(...args);
  } catch (error) {
    if (
      error instanceof RecipeError &&
      [
        "template_parameter_unavailable",
        "invalid_template_parameters",
      ].includes(error.code)
    )
      throw new AppError(
        "invalid_recipe_parameters",
        400,
        "参数无法用于模板绑定。",
      );
    throw error;
  }
}
export async function compileStoredRecipe(
  env: Bindings,
  payload: z.infer<typeof recipeBundleSchema>["payload"],
  nodes: readonly RenderNode[],
  script?: z.infer<typeof recipeBundleSchema>["payload"],
  params: RecipeParameters = {},
  scriptParams: RecipeParameters = {},
): Promise<ReturnType<typeof compileTemplate>> {
  let values: RecipeParameters;
  try {
    values = resolveRecipeParameters(
      payload.parameterDefinitions ?? {},
      params,
    );
  } catch {
    throw new AppError(
      "invalid_recipe_parameters",
      400,
      "参数不符合所选版本定义。",
    );
  }
  const template = payload.kind === "template" ? parseTemplateSource(payload) : undefined;
  if (script) {
    if (
      script.kind !== "script" ||
      payload.kind !== "template" ||
      !recipeDraftTemplateSchema.safeParse(template).success
    )
      throw new AppError(
        "invalid_recipe_template",
        400,
        "组合处理需要脚本与草案绑定模板。",
      );
    const processed = await compileStoredRecipe(
      env,
      script,
      nodes,
      undefined,
      scriptParams,
    );
    return compileParameterizedTemplate(
      nodes,
      template,
      processed.plan,
      values,
    );
  }
  if (payload.kind === "template")
    return compileParameterizedTemplate(
      nodes,
      template,
      undefined,
      values,
    );
  if (!env.RECIPE_RUNNER)
    throw new AppError(
      "recipe_execution_unavailable",
      409,
      "脚本执行尚未启用。",
    );
  await usageBudgetStore(env).admit("scripts");
  const executions = scriptExecutionStore(env);
  const executionId = await executions.start().catch(() => null);
  try {
    const result = {
      plan: await env.RECIPE_RUNNER(
        payload.source,
        nodes,
        payload.parameterDefinitions !== undefined || Object.keys(values).length
          ? values
          : undefined,
      ),
      settings: {},
    };
    if (executionId)
      await executions.finish(executionId, false).catch(() => undefined);
    return result;
  } catch (error) {
    if (executionId)
      await executions.finish(executionId, true).catch(() => undefined);
    if (error instanceof RecipeError && error.code === "script_busy")
      throw new AppError("script_busy", 503, "脚本执行器繁忙。", true);
    throw error;
  }
}
export type RecipeCompiler = (
  nodes: readonly RenderNode[],
) => ReturnType<typeof compileStoredRecipe>;
